import { publicSellerListingSlot } from "./sellerListingVisibility";
import { listingCardColumns } from "./listingColumns";
import { readListingPhotos } from "../src/lib/listingPhotos";
import { listingPhotosInput, photoRevision, validateListingPhotos } from "./listingPhotos";
import { saveListingPhotos } from "./saveListingPhotos";
import { confirmedSpecifications, PRODUCT_TYPES } from '../src/lib/productDetails';
import { caseInsensitiveContains } from './searchPolicy';
import { healthcareRouter } from './healthcare';
import { deleteCustomerHealthcareData } from './healthcarePrivacy';
import { deleteCustomerServiceData } from './servicePrivacy';
import { servicesRouter } from './services';
import { listingPrice, validateListingOffer } from "../src/lib/listingOffer";
import { sellerPartnerships } from "../db/schema";
import { activePartnership } from "./partnershipPolicy";
import { z } from "zod";
import { requireCustomerOwnership, customerOrderSummary } from "./customerOwnership";
import { createOrderInvoicePdf, loadOrderInvoice } from './orderInvoice';
import { TRPCError } from "@trpc/server";
import { eq, desc, asc, or, and } from "drizzle-orm";
import { randomBytes } from "crypto";
import { createRouter, publicQuery } from "./middleware";
import { getDb } from "./queries/connection";
import { listingSizes, reserveSize, checkoutConfiguration } from "./sizeStock";
import { sellers, sellerIdentityDocuments, products, restaurants, menuItems, orders, orderItems, affiliates, listings, customers, deliveryPartners, sellerAdBookings, notifications, plusMemberships, plusPayments, marketingSubscribers, sellerSubscriptions } from "../db/schema";
import { plusPlan } from "./plus";
import { adminRouter } from "./admin";
import { trustRouter } from "./trust";
import { bootstrapRouter } from "./bootstrap";
import { migrateRouter } from "./migrate";
import { syncDemoGroceries } from "./demoGroceries";
import { getServerDeliveryQuote, validateRequestedItems } from "./orderValidation";
import { commissionForLine, PRO_MONTHLY_FEE, sellerPlan } from "./sellerPolicy";
import { encryptIdentity, identityFingerprint, IDENTITY_CONSENT_VERSION, identityStorageReady, parseIdentityDocumentDataUrl } from "./identity";
import { createPesapalPayment, pesapalConfigured } from "./pesapal";
import { pilotDeliveryFee } from "./plusPilot";
import { accountDeletionTokenHash, accountDeletionTokenMatches, newAccountDeletionToken } from "./accountDeletion";
import { reportEmailFailure, sendOrderPlacedEmail, sendSellerApplicationEmail } from "./email";

function orderCode() {
  // Unambiguous alphabet: no O/0, I/1, L — buyers type these codes by hand
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let c = "";
  for (let i = 0; i < 5; i++) c += chars[Math.floor(Math.random() * chars.length)];
  return "US-" + c;
}

const normPhone = (p: string) => p.replace(/[\s-]+/g, "").trim();

const normalizeMarketingPhone = (value: string) => {
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("256")) return `+${digits}`;
  if (digits.startsWith("0")) return `+256${digits.slice(1)}`;
  return `+256${digits}`;
};



// Create guest records as needed; checkout must never rewrite an existing profile.
async function upsertCustomer(db: any, name: string, phone: string, email?: string, location?: string) {
  const p = normPhone(phone);
  const [existing] = await db.select().from(customers).where(eq(customers.phone, p));
  if (!existing) {
    await db.insert(customers).values({ name, phone: p, email: email ?? null, location: location ?? null });
  }
}

export const appRouter = createRouter({
  services: servicesRouter,
  healthcare: healthcareRouter,
  ping: publicQuery.query(() => ({ ok: true, ts: Date.now() })),
  admin: adminRouter,
  trust: trustRouter,
  bootstrap: bootstrapRouter,
  migrate: migrateRouter,

  marketing: createRouter({
    subscribe: publicQuery
      .input(z.object({
        name: z.string().trim().max(255).optional(),
        email: z.string().trim().max(255).optional(),
        phone: z.string().trim().max(32).optional(),
        emailOptIn: z.boolean(),
        whatsappOptIn: z.boolean(),
        consentAccepted: z.boolean(),
        source: z.enum(["homepage", "checkout", "account"]).default("homepage"),
        website: z.string().max(200).optional(),
      }))
      .mutation(async ({ input }) => {
        if (input.website) return { ok: true };
        if (!input.consentAccepted || (!input.emailOptIn && !input.whatsappOptIn)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Choose Email or WhatsApp and accept the marketing consent." });
        }

        const email = input.email?.toLowerCase() || null;
        const phone = input.phone ? normalizeMarketingPhone(input.phone) : null;
        if (input.emailOptIn && (!email || !z.string().email().safeParse(email).success)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Enter a valid email address for email offers." });
        }
        if (input.whatsappOptIn && (!phone || !/^\+256\d{9}$/.test(phone))) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Enter a valid Ugandan WhatsApp number." });
        }

        const db = getDb();
        const match = email && phone
          ? or(eq(marketingSubscribers.email, email), eq(marketingSubscribers.phone, phone))
          : email
            ? eq(marketingSubscribers.email, email)
            : eq(marketingSubscribers.phone, phone!);
        const [existing] = await db.select().from(marketingSubscribers).where(match).limit(1);
        const now = new Date();

        if (existing) {
          await db.update(marketingSubscribers).set({
            name: input.name || existing.name,
            ...(email ? { email, emailOptIn: input.emailOptIn, emailUnsubscribedAt: input.emailOptIn ? null : existing.emailUnsubscribedAt } : {}),
            ...(phone ? { phone, whatsappOptIn: input.whatsappOptIn, whatsappUnsubscribedAt: input.whatsappOptIn ? null : existing.whatsappUnsubscribedAt } : {}),
            consentSource: input.source,
            consentVersion: "2026-09-01",
            consentedAt: now,
          }).where(eq(marketingSubscribers.id, existing.id));
        } else {
          await db.insert(marketingSubscribers).values({
            name: input.name || null,
            email,
            phone,
            emailOptIn: input.emailOptIn,
            whatsappOptIn: input.whatsappOptIn,
            consentSource: input.source,
            consentVersion: "2026-09-01",
            unsubscribeToken: randomBytes(24).toString("hex"),
            consentedAt: now,
          });
        }
        return { ok: true };
      }),
    unsubscribe: publicQuery
      .input(z.object({ token: z.string().length(48), channel: z.enum(["email", "whatsapp", "all"]) }))
      .mutation(async ({ input }) => {
        const db = getDb();
        const [subscriber] = await db.select().from(marketingSubscribers).where(eq(marketingSubscribers.unsubscribeToken, input.token)).limit(1);
        if (!subscriber) return { ok: false };
        const now = new Date();
        await db.update(marketingSubscribers).set({
          ...(input.channel !== "whatsapp" ? { emailOptIn: false, emailUnsubscribedAt: now } : {}),
          ...(input.channel !== "email" ? { whatsappOptIn: false, whatsappUnsubscribedAt: now } : {}),
        }).where(eq(marketingSubscribers.id, subscriber.id));
        return { ok: true };
      }),
  }),

  products: createRouter({
    homepageGroceries: publicQuery.query(async () => {
      const db = getDb();
      await syncDemoGroceries(db);
      const rows = await db
        .select({ product: products, seller: sellers })
        .from(products)
        .innerJoin(sellers, eq(products.sellerId, sellers.id))
        .where(eq(sellers.shopName, "UG Souq Market"));
      return rows.map(({ product, seller }) => ({
        ...product,
        sellerName: seller.shopName,
        sellerVerified: seller.verified,
        sellerRating: seller.rating / 10,
        discount: product.oldPrice ? Math.round((1 - product.price / product.oldPrice) * 100) : 0,
      }));
    }),
    flashSale: publicQuery.query(async () => {
      const db = getDb();
      const rows = await db
        .select({ product: products, seller: sellers })
        .from(products)
        .innerJoin(sellers, eq(products.sellerId, sellers.id))
        .where(eq(products.flashSale, true));
      return rows
        .map(({ product, seller }) => ({
          ...product,
          sellerName: seller.shopName,
          sellerVerified: seller.verified,
          sellerRating: seller.rating / 10,
          discount: product.oldPrice ? Math.round((1 - product.price / product.oldPrice) * 100) : 0,
        }))
        .sort((a, b) => Number(b.sellerVerified) - Number(a.sellerVerified));
    }),
    bySlug: publicQuery.input(z.object({ slug: z.string() })).query(async ({ input }) => {
      const db = getDb();
      const listingMatch = /^listing-(\d+)$/.exec(input.slug);
      if (listingMatch) {
        const listingId = Number(listingMatch[1]);
        const [listingRow] = await db
          .select({ listing: listings, seller: sellers })
          .from(listings)
          .innerJoin(sellers, eq(listings.sellerId, sellers.id))
          .where(and(eq(listings.id, listingId), publicSellerListingSlot()));
        if (!listingRow || listingRow.listing.status !== "approved" || listingRow.seller.status !== "approved") return null;
        const { listing, seller } = listingRow;
        return {
          kind: "listing" as const,
          id: listing.id,
          sellerId: listing.sellerId,
          name: listing.name,
          slug: input.slug,
          category: listing.category,
          ...listingPrice(listing),
          image: listing.imageData ?? "/images/product-default.png",
          images: readListingPhotos(listing.imageData, listing.imageGallery),
          stock: listing.stock, sizeOptions: listing.sizeOptions, productType: listing.productType, requiresSize: listing.requiresSize, specifications: listing.specifications,
          condition: listing.condition,
          warrantyMonths: listing.warrantyMonths,
          flashSale: false,
          createdAt: listing.createdAt,
          sellerName: seller.shopName,
          sellerVerified: seller.verified,
          sellerRating: seller.rating / 10,
          sellerDistrict: seller.district,
        };
      }
      const [row] = await db
        .select({ product: products, seller: sellers })
        .from(products)
        .innerJoin(sellers, eq(products.sellerId, sellers.id))
        .where(eq(products.slug, input.slug));
      if (!row || row.seller.status !== "approved") return null;
      return {
        kind: "product" as const,
        ...row.product,
        images: [row.product.image],
        sellerName: row.seller.shopName,
        sellerVerified: row.seller.verified,
        sellerRating: row.seller.rating / 10,
        sellerDistrict: row.seller.district,
        discount: row.product.oldPrice ? Math.round((1 - row.product.price / row.product.oldPrice) * 100) : 0,
      };
    }),
    bySeller: publicQuery.input(z.object({ sellerId: z.number() })).query(async ({ input }) => {
      const db = getDb();
      const [seller] = await db.select().from(sellers).where(eq(sellers.id, input.sellerId));
      if (!seller || seller.status !== "approved") return null;
      const rows = await db
        .select({ product: products, seller: sellers })
        .from(products)
        .innerJoin(sellers, eq(products.sellerId, sellers.id))
        .where(eq(products.sellerId, input.sellerId));
      const items = rows.map(({ product, seller }) => ({
        kind: "product" as const,
        ...product,
        sellerName: seller.shopName,
        sellerVerified: seller.verified,
        sellerRating: seller.rating / 10,
        discount: product.oldPrice ? Math.round((1 - product.price / product.oldPrice) * 100) : 0,
      }));
      const lrows = await db
        .select({ listing: listingCardColumns, seller: sellers })
        .from(listings)
        .innerJoin(sellers, eq(listings.sellerId, sellers.id))
        .where(and(eq(listings.sellerId, input.sellerId), publicSellerListingSlot()));
      const litems = lrows
        .filter(({ listing }) => listing.status === "approved")
        .map(({ listing, seller }) => ({
          kind: "listing" as const,
          id: listing.id,
          sellerId: listing.sellerId,
          name: listing.name,
          slug: 'listing-' + listing.id,
          category: listing.category,
          ...listingPrice(listing),
          image: listing.imageData ?? "/images/product-default.png",
          stock: listing.stock, sizeOptions: listing.sizeOptions, productType: listing.productType, requiresSize: listing.requiresSize, specifications: listing.specifications,
          condition: listing.condition,
          warrantyMonths: listing.warrantyMonths,
          flashSale: false,
          createdAt: listing.createdAt,
          sellerName: seller.shopName,
          sellerVerified: seller.verified,
          sellerRating: seller.rating / 10,
        }));
      return {
        seller: {
          id: seller.id,
          shopName: seller.shopName,
          verified: seller.verified,
          rating: seller.rating / 10,
          district: seller.district,
        },
        products: [...items, ...litems].sort((a, b) => Number(b.sellerVerified) - Number(a.sellerVerified)),
      };
    }),
    browse: publicQuery
      .input(z.object({
        category: z.string().optional(),
        condition: z.enum(["new", "refurbished", "used"]).optional(),
        deals: z.boolean().optional(),
      }))
      .query(async ({ input }) => {
        const db = getDb();
        const rows = await db
          .select({ product: products, seller: sellers })
          .from(products)
          .innerJoin(sellers, eq(products.sellerId, sellers.id));
        const cat = input.category?.trim().toLowerCase();
        const items = rows
          .filter(({ seller }) => seller.status === "approved")
          .map(({ product, seller }) => ({
            kind: "product" as const,
            ...product,
            sellerName: seller.shopName,
            sellerVerified: seller.verified,
            sellerRating: seller.rating / 10,
            discount: product.oldPrice ? Math.round((1 - product.price / product.oldPrice) * 100) : 0,
          }))
          .filter((p) => (cat ? p.category.toLowerCase() === cat : true))
          .filter((p) => (input.condition ? p.condition === input.condition : true))
          .filter((p) => (input.deals ? p.discount > 0 && p.stock > 0 : true));
        // Approved seller listings appear on the market too, with their uploaded photos
        const lrows = await db
          .select({ listing: listingCardColumns, seller: sellers })
          .from(listings)
          .innerJoin(sellers, eq(listings.sellerId, sellers.id))
          .where(and(eq(listings.status, "approved"), eq(sellers.status, "approved"), publicSellerListingSlot()));
        const litems = lrows
          .map(({ listing, seller }) => ({
            kind: "listing" as const,
            id: listing.id,
            sellerId: listing.sellerId,
            name: listing.name,
            slug: `listing-${listing.id}`,
            category: listing.category,
            ...listingPrice(listing),
            image: listing.imageData ?? "/images/product-default.png",
            stock: listing.stock, sizeOptions: listing.sizeOptions, productType: listing.productType, requiresSize: listing.requiresSize, specifications: listing.specifications,
            condition: listing.condition,
            warrantyMonths: listing.warrantyMonths,
            flashSale: false,
            createdAt: listing.createdAt,
            sellerName: seller.shopName,
            sellerVerified: seller.verified,
            sellerRating: seller.rating / 10,
            }))
          .filter((p) => (cat ? p.category.toLowerCase() === cat : true))
          .filter((p) => (input.condition ? p.condition === input.condition : true))
          .filter((p) => (input.deals ? p.discount > 0 && p.stock > 0 : true));
        return [...items, ...litems].sort((a, b) => Number(b.sellerVerified) - Number(a.sellerVerified));
      }),
    search: publicQuery.input(z.object({ q: z.string().trim().min(1).max(100) })).query(async ({ input }) => {
      const db = getDb();
      const q = input.q;
      const rows = await db
        .select({ product: products, seller: sellers })
        .from(products)
        .innerJoin(sellers, eq(products.sellerId, sellers.id))
        .where(and(eq(sellers.status, "approved"), or(caseInsensitiveContains(products.name, q), caseInsensitiveContains(products.category, q))));
      const productResults = rows
        .map(({ product, seller }) => ({
          kind: "product" as const,
          ...product,
          sellerName: seller.shopName,
          sellerVerified: seller.verified,
          discount: product.oldPrice ? Math.round((1 - product.price / product.oldPrice) * 100) : 0,
        }))
        ;
      const listingRows = await db.select({ listing: listingCardColumns, seller: sellers }).from(listings)
        .innerJoin(sellers, eq(listings.sellerId, sellers.id))
        .where(and(eq(listings.status, "approved"), eq(sellers.status, "approved"), publicSellerListingSlot(), or(caseInsensitiveContains(listings.name, q), caseInsensitiveContains(listings.category, q))));
      const listingResults = listingRows.map(({ listing, seller }) => ({
        kind: "listing" as const, id: listing.id, sellerId: listing.sellerId,
        name: listing.name, slug: `listing-${listing.id}`, category: listing.category,
        ...listingPrice(listing), image: listing.imageData ?? "/images/product-default.png",
        stock: listing.stock, sizeOptions: listing.sizeOptions, productType: listing.productType, requiresSize: listing.requiresSize, specifications: listing.specifications, condition: listing.condition, warrantyMonths: listing.warrantyMonths,
        sellerName: seller.shopName, sellerVerified: seller.verified,
      }));
      return [...productResults, ...listingResults].sort((a, b) => Number(b.sellerVerified) - Number(a.sellerVerified));
    }),
  }),

  food: createRouter({
    search: publicQuery.input(z.object({ q: z.string().trim().min(1).max(100) })).query(async ({ input }) => {
      const db = getDb();
      const q = input.q;
      return db.select().from(restaurants)
        .where(or(caseInsensitiveContains(restaurants.name, q), caseInsensitiveContains(restaurants.cuisine, q), caseInsensitiveContains(restaurants.area, q)))
        .orderBy(desc(restaurants.rating));
    }),
    restaurants: publicQuery.query(async () => {
      const db = getDb();
      return db.select().from(restaurants).orderBy(desc(restaurants.featured), desc(restaurants.rating));
    }),
    restaurant: publicQuery.input(z.object({ slug: z.string() })).query(async ({ input }) => {
      const db = getDb();
      const [r] = await db.select().from(restaurants).where(eq(restaurants.slug, input.slug));
      if (!r) return null;
      const items = await db.select().from(menuItems).where(eq(menuItems.restaurantId, r.id)).orderBy(desc(menuItems.popular), asc(menuItems.price));
      return { ...r, items };
    }),
  }),

  orders: createRouter({
    invoice: publicQuery
      .input(z.object({ code: z.string().trim().min(4).max(32), phone: z.string().trim().min(9).max(32) }))
      .query(async ({ input, ctx }) => {
        ctx.resHeaders.set('Cache-Control', 'private, no-store');
        const invoice = await loadOrderInvoice(ctx.req, input.code, input.phone);
        const bytes = await createOrderInvoicePdf(invoice);
        const code = invoice.order.code.replace(/[^A-Za-z0-9_-]/g, '_');
        return { filename: `UGSouq-Invoice-${code}.pdf`, mimeType: 'application/pdf' as const, data: Buffer.from(bytes).toString('base64') };
      }),
    paymentOptions: publicQuery.query(() => ({ pesapal: pesapalConfigured(), environment: process.env.PESAPAL_ENV === "live" ? "live" as const : "sandbox" as const })),
    create: publicQuery
      .input(z.object({
        customerName: z.string().min(2),
        phone: z.string().min(9),
        email: z.string().trim().email().max(255),
        address: z.string().max(500).default(""),
        zoneId: z.string().default("kampala"),
        deliveryMethod: z.enum(["door", "pickup"]).default("door"),
        stationId: z.string().optional(),
        paymentMethod: z.enum(["mtn_momo", "airtel_money", "cash"]),
        items: z.array(z.object({
          itemType: z.enum(["product", "listing", "menu_item"]),
          itemId: z.number().int().positive(),
          // Kept optional for older clients. The server never trusts these display values.
          name: z.string().optional(),
          price: z.number().optional(),
          qty: z.number().int().min(1).max(99),
          size: z.string().trim().min(1).max(32).optional(),
          configuration: z.string().max(5000).optional(),
        })).min(1).max(50),
        // Kept only so an older cached PWA can still submit. It is deliberately ignored.
        deliveryFee: z.number().optional(),
      }))
      .mutation(async ({ input }) => {
        const db = getDb();
        validateRequestedItems(input.items);
        const quotedDelivery = getServerDeliveryQuote(input);

        const created = await db.transaction(async (tx) => {
          const canonicalItems: Array<{
            itemType: "product" | "listing" | "menu_item";
            itemId: number;
            name: string;
            price: number;
            qty: number;
            size: string | null;
            configuration: string | null;
            sellerId: number | null;
            commissionRate: string;
            commissionFee: number;
            sellerNet: number;
          }> = [];

          const commercialTerms = async (sellerId: number) => {
            const [subscription] = await tx
              .select()
              .from(sellerSubscriptions)
              .where(eq(sellerSubscriptions.sellerId, sellerId));
            const partnershipRows = await tx.select().from(sellerPartnerships).where(eq(sellerPartnerships.sellerId, sellerId));
            return sellerPlan(subscription, new Date(), partnershipRows.find(row => activePartnership(row)));
          };

          for (const requested of input.items) {
            if (requested.itemType === "product") {
              const [row] = await tx
                .select({ item: products })
                .from(products)
                .innerJoin(sellers, eq(products.sellerId, sellers.id))
                .where(and(eq(products.id, requested.itemId), eq(sellers.status, "approved")))
                .for("update");
              if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "A product in your cart is no longer available." });
              const configuration = checkoutConfiguration(row.item, requested.configuration);
              const sized = reserveSize(row.item, requested.size, requested.qty);
              await tx.update(products)
                .set({ stock: sized.stock, sizeOptions: sized.sizeOptions })
                .where(eq(products.id, requested.itemId));
              const terms = await commercialTerms(row.item.sellerId);
              const fee = commissionForLine(row.item.price, requested.qty, terms.commissionRate);
              canonicalItems.push({ configuration, size: sized.size, itemType: "product", itemId: row.item.id, name: row.item.name, price: row.item.price, qty: requested.qty, sellerId: row.item.sellerId, commissionRate: terms.commissionRate.toFixed(4), commissionFee: fee, sellerNet: row.item.price * requested.qty - fee });
              continue;
            }

            if (requested.itemType === "listing") {
              const [row] = await tx
                .select({ item: listings })
                .from(listings)
                .innerJoin(sellers, eq(listings.sellerId, sellers.id))
                .where(and(
                  eq(listings.id, requested.itemId),
                  eq(listings.status, "approved"),
                  eq(sellers.status, "approved"),
                  publicSellerListingSlot(),
                ))
                .for("update");
              if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "A seller listing in your cart is no longer available." });
              const configuration = checkoutConfiguration(row.item, requested.configuration);
              const sized = reserveSize(row.item, requested.size, requested.qty);
              const pricing = listingPrice(row.item);
              if (requested.price == null || requested.price !== pricing.price) {
                throw new TRPCError({ code: "CONFLICT", message: `${row.item.name} has a new price. Refresh the product and update your cart before ordering.` });
              }
              await tx.update(listings)
                .set({ stock: sized.stock, sizeOptions: sized.sizeOptions })
                .where(eq(listings.id, requested.itemId));
              const terms = await commercialTerms(row.item.sellerId);
              const fee = commissionForLine(pricing.price, requested.qty, terms.commissionRate);
              canonicalItems.push({ configuration, size: sized.size, itemType: "listing", itemId: row.item.id, name: row.item.name, price: pricing.price, qty: requested.qty, sellerId: row.item.sellerId, commissionRate: terms.commissionRate.toFixed(4), commissionFee: fee, sellerNet: pricing.price * requested.qty - fee });
              continue;
            }

            if (requested.size) throw new TRPCError({ code: "BAD_REQUEST", message: "Menu items do not offer size selection." });
            const [row] = await tx
              .select({ item: menuItems })
              .from(menuItems)
              .innerJoin(restaurants, eq(menuItems.restaurantId, restaurants.id))
              .where(and(eq(menuItems.id, requested.itemId), eq(restaurants.open, true)));
            if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "A menu item in your cart is no longer available." });
            canonicalItems.push({ configuration: null, size: null, itemType: "menu_item", itemId: row.item.id, name: row.item.name, price: row.item.price, qty: requested.qty, sellerId: null, commissionRate: "0.0000", commissionFee: 0, sellerNet: row.item.price * requested.qty });
          }

          const subtotal = canonicalItems.reduce((sum, item) => sum + item.price * item.qty, 0);
          const phone = normPhone(input.phone);
          const commissionFee = canonicalItems.reduce((sum, item) => sum + item.commissionFee, 0);
          const email = input.email.trim().toLowerCase();
          await upsertCustomer(tx, input.customerName, phone, email, quotedDelivery.address);
          // Plus is still a pilot. Do not waive delivery charges until the benefit,
          // provider settlement and administrator controls are explicitly launched.
          const deliveryFee = pilotDeliveryFee(quotedDelivery.deliveryFee);
          const total = subtotal + deliveryFee;
          const [inserted] = await tx.insert(orders).values({
            code: orderCode(),
            customerName: input.customerName.trim(),
            phone,
            customerEmail: email,
            address: quotedDelivery.address,
            paymentMethod: input.paymentMethod,
            subtotal,
            deliveryFee,
            commissionFee,
            total,
          }).$returningId();
          await tx.insert(orderItems).values(
            canonicalItems.map((item) => ({ orderId: inserted.id, ...item })),
          );
          const [order] = await tx.select().from(orders).where(eq(orders.id, inserted.id));
          return { order, items: canonicalItems };
        });
        await sendOrderPlacedEmail(created.order, created.items)
          .catch((error) => reportEmailFailure(`order ${created.order.code} confirmation`, error));
        return created.order;
      }),
    byPhone: publicQuery.input(z.object({ phone: z.string().min(9) })).query(async ({ input, ctx }) => {
      await requireCustomerOwnership(ctx.req, input.phone);
      const db = getDb();
      const phone = normPhone(input.phone);
      const [customer] = await db.select({ id: customers.id }).from(customers).where(eq(customers.phone, phone)).limit(1);
      if (!customer) return [];
      const myOrders = await db.select().from(orders).where(eq(orders.phone, phone)).orderBy(desc(orders.createdAt)).limit(20);
      const withItems = await Promise.all(
        myOrders.map(async (o) => ({ ...customerOrderSummary(o), items: await db.select({ id: orderItems.id, name: orderItems.name, qty: orderItems.qty, price: orderItems.price, itemType: orderItems.itemType, itemId: orderItems.itemId, size: orderItems.size, configuration: orderItems.configuration }).from(orderItems).where(eq(orderItems.orderId, o.id)) })),
      );
      return withItems;
    }),
    // Buyer says "I've sent the MoMo/Airtel money" — we hold the order as pending_confirmation until admin verifies
    submitPayment: publicQuery
      .input(z.object({
        code: z.string(),
        phone: z.string().min(9),
        ref: z.string().min(6, "Enter the full transaction ID from your MoMo/Airtel message").max(64),
      }))
      .mutation(async ({ input }) => {
        const db = getDb();
        const [order] = await db.select().from(orders).where(eq(orders.code, input.code.trim().toUpperCase()));
        if (!order || normPhone(order.phone) !== normPhone(input.phone)) throw new Error("Order not found for that code and phone number.");
        if (order.paymentMethod === "cash") throw new Error("This order is cash on delivery — no mobile payment needed.");
        if (order.paymentStatus === "paid") return { ok: true, already: true };
        await db.update(orders).set({ paymentStatus: "pending_confirmation", paymentRef: input.ref.trim() }).where(eq(orders.id, order.id));
        return { ok: true, already: false };
      }),
    startPesapalPayment: publicQuery
      .input(z.object({ code: z.string().min(4).max(16), phone: z.string().min(9).max(32) }))
      .mutation(async ({ input }) => {
        const db = getDb();
        const [order] = await db.select().from(orders).where(eq(orders.code, input.code.trim().toUpperCase())).limit(1);
        if (!order || normPhone(order.phone) !== normPhone(input.phone)) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found for that code and phone number." });
        return createPesapalPayment(order);
      }),
    track: publicQuery.input(z.object({ code: z.string(), phone: z.string() })).query(async ({ input }) => {
      const db = getDb();
      const [order] = await db.select().from(orders).where(eq(orders.code, input.code.trim().toUpperCase()));
      if (!order || normPhone(order.phone) !== normPhone(input.phone)) return null;
      const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
      return { ...customerOrderSummary(order), items };
    }),
  }),

  sellers: createRouter({
    verificationReadiness: publicQuery.query(() => ({ secureIdentityUpload: identityStorageReady() })),
    register: publicQuery
      .input(z.object({
        shopName: z.string().min(2),
        ownerName: z.string().min(2),
        phone: z.string().min(9),
        email: z.string().trim().email().max(255).optional(),
        idType: z.string(),
        idNumber: z.string().min(3),
        idDocumentName: z.string().trim().min(1).max(255),
        idDocumentData: z.string().min(1_000).max(1_500_000),
        identityConsentAccepted: z.literal(true),
        district: z.string(),
        landmark: z.string(),
        tin: z.string().optional(),
        payoutMethod: z.string(),
        payoutNumber: z.string().min(9),
        commissionTermsAccepted: z.boolean(),
        sellerContractAccepted: z.boolean(),
      }))
      .mutation(async ({ input }) => {
        const db = getDb();
        if (!input.commissionTermsAccepted || !input.sellerContractAccepted) {
          throw new Error("You must accept seller contract and commission terms.");
        }
        const phone = normPhone(input.phone);
        const [duplicatePhone] = await db.select({ id: sellers.id }).from(sellers).where(eq(sellers.phone, phone)).limit(1);
        if (duplicatePhone) throw new TRPCError({ code: "CONFLICT", message: "A seller account already exists for this phone number." });
        const idNumber = input.idNumber.trim().toUpperCase();
        const fingerprint = identityFingerprint(idNumber);
        const [duplicateIdentity] = await db.select({ id: sellerIdentityDocuments.id }).from(sellerIdentityDocuments).where(eq(sellerIdentityDocuments.idNumberFingerprint, fingerprint)).limit(1);
        if (duplicateIdentity) throw new TRPCError({ code: "CONFLICT", message: "This identity is already linked to a seller account. Contact privacy support if this is unexpected." });
        const idNumberEncrypted = encryptIdentity(idNumber);
        const document = parseIdentityDocumentDataUrl(input.idDocumentData);
        const documentEncrypted = encryptIdentity(document.normalizedDataUrl);
        const documentType = input.idType === "Passport" ? "passport" as const : input.idType === "Driving permit" ? "driving_permit" as const : "national_id" as const;
        const now = new Date();
        const row = await db.transaction(async (tx) => {
          const [created] = await tx.insert(sellers).values({
            shopName: input.shopName, ownerName: input.ownerName, phone,
            email: input.email?.toLowerCase() || null, idType: input.idType, idNumber: null, idPhotoName: null,
            district: input.district, landmark: input.landmark, tin: input.tin || null,
            payoutMethod: input.payoutMethod, payoutNumber: normPhone(input.payoutNumber),
            status: "pending", commissionTermsAccepted: true, sellerContractAccepted: true,
            commissionTermsAcceptedAt: now, sellerContractAcceptedAt: now,
          }).$returningId();
          await tx.insert(sellerIdentityDocuments).values({
            sellerId: created.id, documentType,
            idNumberCiphertext: idNumberEncrypted.ciphertext, idNumberIv: idNumberEncrypted.iv, idNumberTag: idNumberEncrypted.tag,
            idNumberFingerprint: fingerprint, idNumberLast4: idNumber.slice(-4),
            documentCiphertext: documentEncrypted.ciphertext, documentIv: documentEncrypted.iv, documentTag: documentEncrypted.tag,
            mimeType: document.mimeType, originalName: input.idDocumentName.replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 255),
            consentVersion: IDENTITY_CONSENT_VERSION, consentedAt: now, status: "pending",
          });
          return created;
        });
        await db.insert(notifications).values({
          type: "seller_registered", title: "Seller identity review required",
          message: `${input.shopName} submitted a protected identity record for administrator review.`,
          entityType: "seller", entityId: String(row.id),
        });
        await sendSellerApplicationEmail({ id: row.id, email: input.email?.toLowerCase(), ownerName: input.ownerName, shopName: input.shopName })
          .catch((error) => reportEmailFailure(`seller application ${row.id}`, error));
        return { id: row.id };
      }),
    lookup: publicQuery.input(z.object({ phone: z.string().min(9) })).query(async ({ input }) => {
      const db = getDb();
      const phone = input.phone.trim();
      const [row] = await db.select().from(sellers).where(eq(sellers.phone, phone));
      if (!row) return null;
      const myListings = await db.select().from(listings).where(eq(listings.sellerId, row.id)).orderBy(desc(listings.createdAt));
      const [subscription] = await db.select().from(sellerSubscriptions).where(eq(sellerSubscriptions.sellerId, row.id));
      const partnershipRows = await db.select().from(sellerPartnerships).where(eq(sellerPartnerships.sellerId, row.id));
      const plan = sellerPlan(subscription, new Date(), partnershipRows.find(record => activePartnership(record)));
      const catalogueProducts = plan.tier === "partner" ? await db.select({ id: products.id }).from(products).where(eq(products.sellerId, row.id)) : [];
      const visibleRows = await db.select({ id: listings.id }).from(listings).where(and(eq(listings.sellerId, row.id), eq(listings.status, "approved"), publicSellerListingSlot()));
      const visibleIds = new Set(visibleRows.map(item => item.id));
      const listingsUsed = myListings.filter((listing) => !["rejected", "terminated"].includes(listing.status)).length + catalogueProducts.length;
      return {
        id: row.id,
        shopName: row.shopName,
        ownerName: row.ownerName,
        district: row.district,
        verified: row.verified,
        status: row.status,
        listings: myListings.map(listing => ({ ...listing, pausedByPlan: listing.status === "approved" && !visibleIds.has(listing.id), photoRevision: photoRevision(listing.imageData, listing.imageGallery) })),
        plan: { ...plan, listingsUsed, monthlyFee: PRO_MONTHLY_FEE },
      };
    }),
    addListing: publicQuery
      .input(z.object({
        phone: z.string().min(9),
        name: z.string().min(3),
        category: z.string().min(2),
        price: z.number().int().min(100).max(2_000_000_000),
        oldPrice: z.number().optional(),
        offerPercent: z.number().int().min(1).max(99).optional(),
        offerStartsAt: z.string().datetime().optional(),
        offerEndsAt: z.string().datetime().optional(),
        stock: z.number().int().min(1).max(10000),
        sizeOptions: z.array(z.object({ label: z.string().max(32), stock: z.number().int().min(0).max(10000) })).max(30).optional(),
        productType: z.enum(PRODUCT_TYPES).optional(),
        requiresSize: z.boolean().optional(),
        specifications: z.array(z.object({ label: z.string().max(48), value: z.string().max(160) })).max(20).optional(),
        condition: z.enum(["new", "refurbished", "used"]),
        warrantyMonths: z.number().min(0).max(60),
        isBranded: z.boolean().default(false),
        brandName: z.string().trim().max(128).optional(),
        authenticityEvidence: z.string().trim().max(1000).optional(),
        imageNote: z.string().optional(),
        imageData: z.string().min(1).max(2_000_000),
        additionalImages: z.array(z.string().max(350_000)).max(5).optional(),
      }))
      .mutation(async ({ input }) => {
        if (input.oldPrice != null) throw new TRPCError({ code: "BAD_REQUEST", message: "Use the regular price, discount percentage and offer dates. Refresh the seller listing form." });
        const photos = validateListingPhotos([input.imageData, ...(input.additionalImages ?? [])]);
        const sizes = listingSizes(input.category, input.sizeOptions, input);
        let specifications;
        try { specifications = confirmedSpecifications(input); } catch (error) { throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Confirm product specifications." }); }
        let offer;
        try { offer = validateListingOffer(input); } catch (error) {
          throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Invalid offer." });
        }
        const db = getDb();
        // Serialize slot admission so simultaneous uploads cannot both claim the last slot.
        return db.transaction(async tx => {
          const [seller] = await tx.select().from(sellers).where(eq(sellers.phone, input.phone.trim())).for("update");
          if (!seller) throw new Error("No shop registered with this phone number. Register your shop first.");
          if (seller.status !== "approved") throw new Error("Your shop must be approved before you can list items.");
          if (input.isBranded && (!input.brandName || !input.authenticityEvidence || input.authenticityEvidence.length < 10)) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Branded goods require a brand name and supplier, invoice, serial-number or authorization evidence." });
          }
          const [subscription] = await tx.select().from(sellerSubscriptions).where(eq(sellerSubscriptions.sellerId, seller.id));
          const partnershipRows = await tx.select().from(sellerPartnerships).where(eq(sellerPartnerships.sellerId, seller.id));
          const plan = sellerPlan(subscription, new Date(), partnershipRows.find(record => activePartnership(record)));
          const sellerListings = await tx.select().from(listings).where(eq(listings.sellerId, seller.id));
          const catalogueProducts = plan.tier === "partner" ? await tx.select({ id: products.id }).from(products).where(eq(products.sellerId, seller.id)) : [];
          const listingsUsed = sellerListings.filter((listing) => !["rejected", "terminated"].includes(listing.status)).length + catalogueProducts.length;
          if (listingsUsed >= plan.listingLimit) {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: plan.tier === "free"
                ? `Your ${plan.listingLimit} free listing slots are in use. Upgrade to Seller Pro for up to 50 active listings.`
                : `Your ${plan.tier === "partner" ? "pilot" : "Seller Pro"} limit of ${plan.listingLimit} active listings is in use. Contact support for a larger business plan.`,
            });
          }
          const [row] = await tx.insert(listings).values({
            sellerId: seller.id,
            name: input.name,
            category: input.category,
            price: input.price,
            oldPrice: null,
            ...offer,
            stock: sizes.length ? sizes.reduce((sum, size) => sum + size.stock, 0) : input.stock,
            sizeOptions: sizes.length ? JSON.stringify(sizes) : null,
            productType: input.productType ?? null, requiresSize: input.requiresSize ?? false, specifications: specifications.length ? JSON.stringify(specifications) : null,
            condition: input.condition,
            warrantyMonths: input.condition === "new" ? 0 : input.warrantyMonths,
            imageNote: input.imageNote ?? "Photo uploaded by seller",
            ...photos,
            isBranded: input.isBranded,
            brandName: input.isBranded ? input.brandName : null,
            authenticityEvidence: input.isBranded ? input.authenticityEvidence : null,
            status: "pending",
          }).$returningId();
          await tx.insert(notifications).values({
            type: "listing_pending",
            title: "New Listing Pending Review",
            message: `${seller.shopName} added ${input.name}`,
            entityType: "listing",
            entityId: String(row.id),
          });
          return { id: row.id };
        });
      }),
    updateListingPhotos: publicQuery.input(z.object({
      phone: z.string().trim().min(9).max(32), id: z.number().int().positive(),
      photos: listingPhotosInput, expectedRevision: z.string().regex(/^[a-f0-9]{64}$/),
    })).mutation(async ({ input, ctx }) => {
      await requireCustomerOwnership(ctx.req, input.phone);
      const [seller] = await getDb().select().from(sellers).where(eq(sellers.phone, normPhone(input.phone)));
      if (!seller || seller.status !== "approved") throw new TRPCError({ code: "FORBIDDEN", message: "An approved shop with this secured account phone is required to edit photos." });
      return saveListingPhotos({ ...input, sellerId: seller.id });
    }),
    bookAd: publicQuery
      .input(z.object({
        phone: z.string().min(9),
        listingId: z.number().int().positive(),
        planType: z.enum(["weekly", "monthly"]),
        headline: z.string().trim().min(5).max(90),
        message: z.string().trim().min(10).max(180),
        objective: z.enum(["product_sales", "product_views", "shop_visits"]),
        cta: z.enum(["shop_now", "view_product", "visit_shop"]),
        requestedStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        notes: z.string().trim().max(255).optional(),
      }))
      .mutation(async ({ input }) => {
        const db = getDb();
        const digits = input.phone.replace(/\D/g, "");
        const canonicalPhone = digits.startsWith("256") ? `0${digits.slice(3)}` : digits.length === 9 ? `0${digits}` : digits;
        const allSellers = await db.select().from(sellers);
        const seller = allSellers.find((candidate) => {
          const candidateDigits = candidate.phone.replace(/\D/g, "");
          const candidatePhone = candidateDigits.startsWith("256") ? `0${candidateDigits.slice(3)}` : candidateDigits.length === 9 ? `0${candidateDigits}` : candidateDigits;
          return candidatePhone === canonicalPhone;
        });
        if (!seller) throw new TRPCError({ code: "NOT_FOUND", message: "No shop is registered with this phone number." });
        if (seller.status !== "approved") throw new TRPCError({ code: "BAD_REQUEST", message: "Your shop must be approved before booking an advert." });

        const [selectedListing] = await db.select().from(listings).where(and(eq(listings.sellerId, seller.id), eq(listings.id, input.listingId), eq(listings.status, "approved"), publicSellerListingSlot()));
        if (!selectedListing) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "You need at least one approved product listing before booking an advert." });
        }
        if (selectedListing.stock < 1) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Choose an approved product that is currently in stock." });
        }

        const existingBookings = await db.select().from(sellerAdBookings).where(eq(sellerAdBookings.sellerId, seller.id));
        const openBooking = existingBookings.find((booking) => ["booked", "paid", "active"].includes(booking.status));
        if (openBooking) {
          throw new TRPCError({ code: "CONFLICT", message: `Your shop already has advert booking AD-${openBooking.id} (${openBooking.status}).` });
        }

        const amount = input.planType === "weekly" ? 25000 : 50000;
        const [row] = await db.insert(sellerAdBookings).values({
          sellerId: seller.id,
          listingId: selectedListing.id,
          planType: input.planType,
          amount,
          headline: input.headline,
          message: input.message,
          objective: input.objective,
          cta: input.cta,
          requestedStartDate: input.requestedStartDate ?? null,
          status: "booked",
          notes: input.notes ?? null,
        }).$returningId();
        return { id: row.id, reference: `AD-${row.id}`, amount, shopName: seller.shopName, productName: selectedListing.name, headline: input.headline, planType: input.planType };
      }),
  }),

  delivery: createRouter({
    registerPartner: publicQuery
      .input(z.object({
        fullName: z.string().min(2),
        phone: z.string().min(9),
        area: z.string().min(2),
        vehicleType: z.enum(["boda", "car", "van", "truck"]),
        payoutMethod: z.enum(["mtn_momo", "airtel_money"]),
        payoutNumber: z.string().min(9),
        contractAccepted: z.boolean(),
        deliveryShareAccepted: z.boolean(),
      }))
      .mutation(async ({ input }) => {
        const db = getDb();
        if (!input.contractAccepted || !input.deliveryShareAccepted) {
          throw new Error("You must accept delivery contract and 10% platform share terms.");
        }

        const [row] = await db.insert(deliveryPartners).values({
          fullName: input.fullName,
          phone: normPhone(input.phone),
          area: input.area,
          vehicleType: input.vehicleType,
          payoutMethod: input.payoutMethod,
          payoutNumber: normPhone(input.payoutNumber),
          contractAccepted: true,
          deliveryShareAccepted: true,
          contractAcceptedAt: new Date(),
          status: "pending",
        }).$returningId();
        return { id: row.id };
      }),
  }),

  customers: createRouter({
    // Create or update the buyer's account (name + delivery location)
    register: publicQuery
      .input(z.object({
        name: z.string().min(2),
        phone: z.string().min(9),
        email: z.string().trim().email().max(255).optional(),
        location: z.string().min(3),
        deletionToken: z.string().min(32).max(128).optional(),
      }))
      .mutation(async ({ input }) => {
        const db = getDb();
        const phone = normPhone(input.phone);
        const email = input.email?.trim().toLowerCase();
        const [existing] = await db.select().from(customers).where(eq(customers.phone, phone)).limit(1);
        if (existing?.deletionTokenHash) {
          if (!input.deletionToken || !accountDeletionTokenMatches(input.deletionToken, existing.deletionTokenHash)) {
            throw new TRPCError({ code: "UNAUTHORIZED", message: "This account is secured on another device. Use the original device or verified recovery before changing it." });
          }
          await db.update(customers).set({
            name: input.name.trim(),
            ...(email ? { email } : {}),
            location: input.location.trim(),
          }).where(eq(customers.id, existing.id));
          const [customer] = await db.select().from(customers).where(eq(customers.id, existing.id));
          const { deletionTokenHash: _deletionTokenHash, ...safeCustomer } = customer;
          return { customer: safeCustomer, deletionToken: input.deletionToken };
        }

        const [retainedOrder] = await db.select({ id: orders.id }).from(orders).where(eq(orders.phone, phone)).limit(1);
        if (existing || retainedOrder) {
          throw new TRPCError({ code: "UNAUTHORIZED", message: "An existing account or order history requires verified recovery. Creating a profile cannot claim it." });
        }
        const deletionToken = newAccountDeletionToken();
        const deletionTokenHash = accountDeletionTokenHash(deletionToken);
        await db.insert(customers).values({ name: input.name.trim(), phone, email: email ?? null, location: input.location.trim(), deletionTokenHash });
        const [customer] = await db.select().from(customers).where(eq(customers.phone, phone));
        const { deletionTokenHash: _deletionTokenHash, ...safeCustomer } = customer;
        return { customer: safeCustomer, deletionToken };
      }),
    // Profile + full order history — the buyer's account home
    me: publicQuery.input(z.object({ phone: z.string().min(9) })).query(async ({ input, ctx }) => {
      await requireCustomerOwnership(ctx.req, input.phone);
      const db = getDb();
      const phone = normPhone(input.phone);
      const [customer] = await db.select().from(customers).where(eq(customers.phone, phone));
      if (!customer) return { customer: null, orders: [], membership: null, membershipRecord: null };
      const myOrders = await db.select().from(orders).where(eq(orders.phone, phone)).orderBy(desc(orders.createdAt)).limit(20);
      const withItems = await Promise.all(
        myOrders.map(async (o) => ({ ...customerOrderSummary(o), items: await db.select({ id: orderItems.id, name: orderItems.name, qty: orderItems.qty, price: orderItems.price, itemType: orderItems.itemType, itemId: orderItems.itemId, size: orderItems.size, configuration: orderItems.configuration }).from(orderItems).where(eq(orderItems.orderId, o.id)) })),
      );
      const [membership] = await db.select().from(plusMemberships).where(eq(plusMemberships.customerId, customer.id));
      const activeMembership = membership && membership.status === "active" && membership.expiresAt && membership.expiresAt > new Date()
        ? membership
        : null;
      const { deletionTokenHash: _deletionTokenHash, ...safeCustomer } = customer;
      return { customer: safeCustomer, orders: withItems, membership: activeMembership, membershipRecord: membership ?? null };
    }),
    // The device-held credential prevents deletion by someone who merely knows a phone number.
    deleteAccount: publicQuery
      .input(z.object({ phone: z.string().min(9), deletionToken: z.string().min(32).max(128), confirmation: z.literal("DELETE") }))
      .mutation(async ({ input }) => {
        const db = getDb();
        const phone = normPhone(input.phone);
        const [customer] = await db.select().from(customers).where(eq(customers.phone, phone)).limit(1);
        if (!customer || !accountDeletionTokenMatches(input.deletionToken, customer.deletionTokenHash)) {
          throw new TRPCError({ code: "UNAUTHORIZED", message: "This device is not authorised to delete that account." });
        }

        await db.transaction(async (tx) => {
          await deleteCustomerHealthcareData(tx, customer.id);
          await deleteCustomerServiceData(tx, customer.id);
          await tx.delete(marketingSubscribers).where(or(
            eq(marketingSubscribers.phone, phone),
            eq(marketingSubscribers.phone, normalizeMarketingPhone(phone)),
            ...(customer.email ? [eq(marketingSubscribers.email, customer.email)] : []),
          ));
          await tx.update(plusMemberships).set({ status: "cancelled", expiresAt: new Date() }).where(eq(plusMemberships.customerId, customer.id));
          await tx.delete(customers).where(eq(customers.id, customer.id));
        });
        return { deleted: true, retainedTransactionRecords: true };
      }),
  }),

  plus: createRouter({
    plan: publicQuery.query(() => plusPlan),
    status: publicQuery.input(z.object({ phone: z.string().min(9) })).query(async ({ input, ctx }) => {
      await requireCustomerOwnership(ctx.req, input.phone);
      const db = getDb();
      const [customer] = await db.select().from(customers).where(eq(customers.phone, normPhone(input.phone)));
      if (!customer) return { membership: null, latestPayment: null };
      const [membership] = await db.select().from(plusMemberships).where(eq(plusMemberships.customerId, customer.id));
      const [latestPayment] = await db.select().from(plusPayments).where(eq(plusPayments.customerId, customer.id)).orderBy(desc(plusPayments.createdAt)).limit(1);
      const active = membership && membership.status === "active" && membership.expiresAt && membership.expiresAt > new Date() ? membership : null;
      return { membership: active, membershipRecord: membership ?? null, latestPayment: latestPayment ?? null };
    }),
  }),

  affiliates: createRouter({
    join: publicQuery
      .input(z.object({ name: z.string().min(2), phone: z.string().min(9), channel: z.string() }))
      .mutation(async ({ input }) => {
        const db = getDb();
        const code = "AFF-" + Math.random().toString(36).slice(2, 8).toUpperCase();
        await db.insert(affiliates).values({ ...input, code });
        return { code };
      }),
  }),
});

export type AppRouter = typeof appRouter;
