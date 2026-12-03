import { sql } from "drizzle-orm";
import { listings } from "../db/schema";
import { FREE_LISTING_LIMIT, PRO_LISTING_LIMIT } from "./sellerPolicy";

export const SELLER_FREE_SLOT_CHOICES_SQL = `CREATE TABLE IF NOT EXISTS seller_free_slot_choices (
  seller_id BIGINT UNSIGNED NOT NULL,
  listing_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (seller_id, listing_id)
)`;

// Use the same predicate for search, item details, ads and checkout. It never rewrites
// listing or order records. Owner-selected approved listings rank first, then oldest ID.
// Admin catalogue products are separate from self-service seller listings.
export function publicSellerListingSlot() {
  return sql<boolean>`(
    EXISTS (
      SELECT 1 FROM seller_partnerships AS slot_partner
      WHERE slot_partner.seller_id = ${listings.sellerId}
        AND slot_partner.status = 'active' AND slot_partner.signed_at IS NOT NULL
        AND slot_partner.document_hash <> '' AND slot_partner.seller_signatory <> ''
        AND slot_partner.platform_signatory <> ''
        AND slot_partner.starts_at <= CURRENT_TIMESTAMP AND slot_partner.ends_at > CURRENT_TIMESTAMP
        AND slot_partner.commission_rate BETWEEN 0 AND 1
        AND slot_partner.listing_limit BETWEEN 20 AND 1000
    )
    OR (
      SELECT COUNT(*) FROM listings AS slot_other
      LEFT JOIN seller_free_slot_choices AS other_choice
        ON other_choice.seller_id = slot_other.seller_id AND other_choice.listing_id = slot_other.id
      LEFT JOIN seller_free_slot_choices AS this_choice
        ON this_choice.seller_id = ${listings.sellerId} AND this_choice.listing_id = ${listings.id}
      WHERE slot_other.seller_id = ${listings.sellerId} AND slot_other.status = 'approved'
        AND (
          (other_choice.listing_id IS NOT NULL AND this_choice.listing_id IS NULL)
          OR ((other_choice.listing_id IS NULL) = (this_choice.listing_id IS NULL) AND slot_other.id < ${listings.id})
        )
    ) < CASE WHEN EXISTS (
      SELECT 1 FROM seller_subscriptions AS slot_pro
      WHERE slot_pro.seller_id = ${listings.sellerId}
        AND slot_pro.tier = 'premium' AND slot_pro.is_active = TRUE
        AND (slot_pro.expires_at IS NULL OR slot_pro.expires_at > CURRENT_TIMESTAMP)
    ) THEN ${PRO_LISTING_LIMIT} ELSE ${FREE_LISTING_LIMIT} END
  )`;
}
