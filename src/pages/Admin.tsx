import ProductGallery from '../components/ProductGallery'
import ListingPhotoManager from '../components/ListingPhotoManager'
import { readListingPhotos } from '../lib/listingPhotos'
import HealthcareAdminPanel from '../components/admin/HealthcareAdminPanel'
import ServiceAdminPanel from '../components/admin/ServiceAdminPanel'
import PartnershipPanel from "../components/admin/PartnershipPanel"
import SellerFreeSlotsPanel from "../components/admin/SellerFreeSlotsPanel"
import { readSizes } from '../lib/sizes'
import SizeInventoryPanel from '../components/admin/SizeInventoryPanel'
import { useEffect, useState } from 'react'
import React from 'react'
import { useLocation, useNavigate } from 'react-router'
import { trpc } from '../providers/trpc'
import { clearAdminSessionKey, getAdminSessionKey, setAdminSessionKey } from '../lib/adminSession'
import BuyersPanel from '../components/admin/BuyersPanel'
import { NotificationsPanel, PaymentsPanel, PlusMembersPanel, ReportsPanel } from '../components/admin/OperationsPanels'
import {
  LayoutDashboard, Store, Package, ShoppingCart, Users, CreditCard,
  Truck, RotateCcw, Megaphone, Link2, Settings, FileText, LogOut,
  Search, CheckCircle, AlertTriangle, Check, X, DollarSign,
  TrendingUp, TrendingDown, Save, RefreshCw, Mail, MessageCircle, Eye, ShieldCheck, Lock
} from 'lucide-react'

const STATUS_LABEL: Record<string, string> = {
  placed: "Placed", confirmed: "Confirmed", pending_delivery: "Preparing",
  on_the_way: "Delivering", delivered: "Delivered", cancelled: "Cancelled",
}

const STATUS_COLORS: Record<string, string> = {
  placed: "bg-neutral-100 text-neutral-700",
  confirmed: "bg-blue-100 text-blue-700",
  pending_delivery: "bg-amber-100 text-amber-700",
  on_the_way: "bg-sky-100 text-sky-700",
  delivered: "bg-emerald-100 text-emerald-700",
  cancelled: "bg-red-100 text-red-700",
}

const SELLER_STATUS_COLORS: Record<string, string> = {
  pending: "bg-amber-100 text-amber-700",
  approved: "bg-emerald-100 text-emerald-700",
  rejected: "bg-red-100 text-red-700",
  suspended: "bg-orange-100 text-orange-700",
  terminated: "bg-gray-100 text-gray-700",
}

const ORDER_STATUSES = ["placed","confirmed","pending_delivery","on_the_way","delivered","cancelled"] as const
const ADMIN_TAB_IDS = new Set([
  'healthcare', 'services', 'overview', 'sellers', 'listings', 'orders', 'payments', 'customers', 'plus',
  'accounts', 'payouts', 'deliveries', 'returns', 'ads', 'marketing',
  'notifications', 'affiliates', 'audit', 'reports', 'settings',
])

const maskSensitive = (value: string | null | undefined) => {
  const clean = String(value ?? "").trim()
  if (!clean) return "Missing"
  return clean.length <= 4 ? "••••" : `••••${clean.slice(-4)}`
}

function StatusBadge({ status }: { status: string }) {
  return <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_COLORS[status] || STATUS_COLORS.placed}`}>{STATUS_LABEL[status] || status}</span>
}

function PaymentBadge({ status }: { status: string | null | undefined }) {
  const s = status || "unpaid"
  const cls = s === "paid" ? "bg-emerald-100 text-emerald-700" : s === "pending_confirmation" ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"
  const text = s === "paid" ? "Paid" : s === "pending_confirmation" ? "Confirming" : "Unpaid"
  return <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${cls}`}>{text}</span>
}

function Card({ title, value, icon: Icon, color = "neutral" }: { title: string; value: string; icon: any; color?: string }) {
  const colorMap: Record<string, string> = {
    neutral: "bg-neutral-100 text-neutral-600",
    green: "bg-emerald-100 text-emerald-600",
    blue: "bg-blue-100 text-blue-600",
    amber: "bg-amber-100 text-amber-600",
    red: "bg-red-100 text-red-600",
    purple: "bg-purple-100 text-purple-600",
  }
  return (
    <div className="bg-white rounded-xl border border-neutral-200 p-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs text-neutral-500 font-medium uppercase">{title}</p>
          <p className="text-2xl font-bold mt-1">{value}</p>
        </div>
        <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${colorMap[color] || colorMap.neutral}`}>
          <Icon size={20} />
        </div>
      </div>
    </div>
  )
}

function QueryError({ title, error, onRetry }: { title: string; error: string; onRetry: () => void }) {
  return (
    <div className="bg-red-50 border border-red-200 rounded-xl p-4">
      <div className="flex items-center gap-2 text-red-700 font-medium">
        <AlertTriangle size={16} />
        <span>{title}</span>
      </div>
      <p className="text-sm text-red-600 mt-1">{error}</p>
      <button onClick={onRetry} className="mt-2 text-sm px-3 py-1.5 bg-red-600 text-white rounded-lg font-medium">Retry</button>
    </div>
  )
}

function Loading() {
  return <div className="p-8 text-center text-neutral-500 flex items-center justify-center gap-2"><RefreshCw size={16} className="animate-spin" /> Loading...</div>
}

// ============================================
// SELLERS
// ============================================
function Sellers({ adminKey }: { adminKey: string }) {
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "approved" | "rejected" | "suspended" | "terminated">("all")
  const { data, isLoading, error, refetch } = trpc.admin.sellers.useQuery(
    { key: adminKey, search: search || undefined, status: statusFilter === "all" ? undefined : statusFilter },
    { enabled: !!adminKey }
  )
  const setSellerStatus = trpc.admin.setSellerStatus.useMutation({ onSuccess: () => refetch() })
  const setSellerVerification = trpc.admin.setSellerVerification.useMutation({ onSuccess: () => refetch() })
  const setSellerPlan = trpc.admin.setSellerPlan.useMutation({ onSuccess: () => refetch() })
  const [approvalChecks, setApprovalChecks] = useState<Record<number, { identityReviewed: boolean; locationReviewed: boolean; payoutReviewed: boolean }>>({})
  const [actionError, setActionError] = useState<{ sellerId: number; message: string } | null>(null)
  const [identityPreview, setIdentityPreview] = useState<any>(null)
  const viewSellerIdentity = trpc.admin.viewSellerIdentity.useMutation({ onSuccess: (record) => setIdentityPreview(record) })
  const reviewSellerIdentity = trpc.admin.reviewSellerIdentity.useMutation({ onSuccess: () => { setIdentityPreview(null); refetch() } })
  const list = (data as any[]) ?? []
  if (isLoading) return <Loading />
  if (error) return <QueryError title="Failed to load sellers" error={error.message} onRetry={() => refetch()} />
  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by shop, owner, phone, district..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-neutral-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500" />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)}
          className="px-3 py-2 rounded-lg border border-neutral-200 text-sm bg-white">
          <option value="all">All Status</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="suspended">Suspended</option>
          <option value="terminated">Terminated</option>
        </select>
      </div>
      <div className="space-y-3">
        {list.length === 0 && <p className="text-neutral-500">No sellers found.</p>}
        {list.map((s: any) => {
          const sid = Number(s?.id ?? 0)
          const status = String(s?.status ?? "pending")
          const checks = approvalChecks[sid] ?? { identityReviewed: false, locationReviewed: false, payoutReviewed: false }
          const protectedIdentityApproved = s?.identity?.status === 'approved'
          const applicationComplete = Boolean(
            s?.idType && protectedIdentityApproved && s?.district && s?.landmark && s?.payoutMethod && s?.payoutNumber &&
            s?.sellerContractAccepted && s?.commissionTermsAccepted
          )
          const reviewComplete = checks.identityReviewed && checks.locationReviewed && checks.payoutReviewed
          const updateCheck = (key: keyof typeof checks, checked: boolean) => {
            setApprovalChecks((current) => ({ ...current, [sid]: { ...checks, [key]: checked } }))
          }
          return (
            <div key={sid || Math.random()} className="bg-white rounded-xl border border-neutral-200 p-4">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="font-bold text-sm">{s?.shopName ?? "Unknown"}</span>
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${SELLER_STATUS_COLORS[status] || SELLER_STATUS_COLORS.pending}`}>{status}</span>
                {s?.verified && <span className="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 font-medium flex items-center gap-1"><CheckCircle size={12} /> Verified</span>}
                {status === "approved" && !applicationComplete && <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-medium flex items-center gap-1"><AlertTriangle size={12} /> Approval review incomplete</span>}
              </div>
              <p className="text-sm text-neutral-600">{s?.ownerName ?? "-"} · {s?.phone ?? "-"} · {s?.district ?? "-"}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <span className={`rounded-full px-2 py-1 font-semibold ${s?.identity?.status === 'approved' ? 'bg-emerald-100 text-emerald-700' : s?.identity?.status === 'rejected' ? 'bg-red-100 text-red-700' : s?.identity?.status === 'deleted' ? 'bg-neutral-100 text-neutral-600' : 'bg-amber-100 text-amber-700'}`}>
                  Identity: {s?.identity?.status ?? 'not submitted'}{s?.identity?.idNumberLast4 ? ` · ending ${s.identity.idNumberLast4}` : ''}
                </span>
                {s?.identity && (
                  <button onClick={() => viewSellerIdentity.mutate({ key: adminKey, sellerId: sid })} disabled={viewSellerIdentity.isPending}
                    className="inline-flex items-center gap-1 rounded-lg border border-neutral-300 bg-white px-2 py-1 font-semibold disabled:opacity-50"><Eye size={12} /> Protected review</button>
                )}
              </div>
              {identityPreview?.sellerId === sid && (
                <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-4 text-xs text-sky-950">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-extrabold flex items-center gap-1"><Lock size={13} /> Restricted identity evidence</p>
                    <button onClick={() => setIdentityPreview(null)} className="font-bold underline">Close</button>
                  </div>
                  <p className="mt-2">Type: {String(identityPreview.documentType).replaceAll('_', ' ')} · Number: {identityPreview.idNumber ?? `deleted (ending ${identityPreview.idNumberLast4})`}</p>
                  <p className="mt-1">Purpose: {identityPreview.purpose}</p>
                  <p className="mt-1">Consent: {identityPreview.consentVersion} · {new Date(identityPreview.consentedAt).toLocaleString()}</p>
                  {identityPreview.documentData ? (
                    <img src={identityPreview.documentData} alt="Restricted seller identity evidence" className="mt-3 max-h-80 max-w-full rounded-lg border border-sky-200 object-contain" />
                  ) : <p className="mt-3 rounded-lg bg-white p-3 font-semibold">The raw document has been deleted under the retention policy.</p>}
                  {identityPreview.reviewNotes && <p className="mt-2"><b>Review notes:</b> {identityPreview.reviewNotes}</p>}
                  {identityPreview.status === 'pending' && identityPreview.documentData && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button onClick={() => {
                        const notes = window.prompt('Record what you checked (required). Do not copy the full ID number into notes.')
                        if (notes?.trim() && notes.trim().length >= 5) reviewSellerIdentity.mutate({ key: adminKey, sellerId: sid, decision: 'approved', notes: notes.trim() })
                      }} disabled={reviewSellerIdentity.isPending} className="rounded-lg bg-emerald-600 px-3 py-2 font-bold text-white disabled:opacity-50"><ShieldCheck size={13} className="mr-1 inline" />Accept identity</button>
                      <button onClick={() => {
                        const notes = window.prompt('State the reason for rejection (required). Do not copy the full ID number into notes.')
                        if (notes?.trim() && notes.trim().length >= 5) reviewSellerIdentity.mutate({ key: adminKey, sellerId: sid, decision: 'rejected', notes: notes.trim() })
                      }} disabled={reviewSellerIdentity.isPending} className="rounded-lg bg-red-600 px-3 py-2 font-bold text-white disabled:opacity-50">Reject identity</button>
                    </div>
                  )}
                </div>
              )}
              <p className="text-xs text-neutral-400 mt-1">{s?.totalListings ?? 0} listings · {s?.totalOrders ?? 0} orders · Joined {s?.createdAt ? new Date(s.createdAt).toLocaleDateString() : "-"}</p>
              <div className="mt-2 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs text-neutral-700">
                <b>{s?.plan?.tier === 'partner' ? 'Signed pilot' : s?.plan?.tier === 'pro' ? 'Seller Pro' : 'Free seller'}</b> · {s?.plan?.listingsUsed ?? 0}/{s?.plan?.listingLimit ?? 7} listing slots · {Number((Number(s?.plan?.commissionRate ?? 0.07) * 100).toFixed(2))}% commission
                {s?.plan?.expiresAt && <span> · expires {new Date(s.plan.expiresAt).toLocaleDateString()}</span>}
              </div>
              <details className="mt-3 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-xs text-neutral-700">
                <summary className="cursor-pointer font-semibold">Application review</summary>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <p><b>Identity:</b> {s?.idType || "Missing"} · {protectedIdentityApproved ? `accepted · ending ${s?.identity?.idNumberLast4}` : 'protected review required'}</p>
                  <p><b>Location:</b> {[s?.district, s?.landmark].filter(Boolean).join(" · ") || "Missing"}</p>
                  <p><b>Payout:</b> {s?.payoutMethod || "Missing"} · {maskSensitive(s?.payoutNumber)}</p>
                  <p><b>Seller agreement:</b> {s?.sellerContractAccepted ? "Accepted by seller" : "Missing"}</p>
                  <p><b>Commission terms:</b> {s?.commissionTermsAccepted ? "Accepted by seller" : "Missing"}</p>
                </div>
                {(status === "pending" || (status === "approved" && !s?.verified)) && (
                  <div className="mt-3 space-y-2 border-t border-neutral-100 pt-3">
                    <label className="flex items-center gap-2"><input type="checkbox" checked={checks.identityReviewed} disabled={!s?.idType || !protectedIdentityApproved} onChange={(e) => updateCheck("identityReviewed", e.target.checked)} /> Protected identity decision reviewed</label>
                    <label className="flex items-center gap-2"><input type="checkbox" checked={checks.locationReviewed} disabled={!s?.district || !s?.landmark} onChange={(e) => updateCheck("locationReviewed", e.target.checked)} /> Business location reviewed</label>
                    {status === "pending" && <label className="flex items-center gap-2"><input type="checkbox" checked={checks.payoutReviewed} disabled={!s?.payoutMethod || !s?.payoutNumber} onChange={(e) => updateCheck("payoutReviewed", e.target.checked)} /> Payout details reviewed</label>}
                    {status === "pending" && !applicationComplete && <p className="font-semibold text-amber-700">Approval is locked until the seller completes every required application field and agreement.</p>}
                  </div>
                )}
              </details>
              <PartnershipPanel adminKey={adminKey} sellerId={sid} onChanged={() => refetch()} />
              {status === "approved" && (s.freeSlotOptions?.length > (s.plan?.freeLimit ?? 7) || s.preferredFreeListingIds?.length > 0) && <SellerFreeSlotsPanel adminKey={adminKey} sellerId={sid} max={s.plan?.freeLimit ?? 7} listings={s.freeSlotOptions ?? []} preferred={s.preferredFreeListingIds ?? []} onSaved={() => { void refetch() }} />}
              {status === "pending" && (
                <div className="mt-3 flex gap-2">
                  <button onClick={() => {
                    if (!sid || !applicationComplete || !reviewComplete) return
                    setActionError(null)
                    if (window.confirm(`Approve ${s?.shopName}? The seller agreements and review checklist will be recorded in the audit log.`)) {
                      setSellerStatus.mutate(
                        { key: adminKey, id: sid, status: "approved", approvalChecklist: { identityReviewed: true, locationReviewed: true, payoutReviewed: true } },
                        { onError: (mutationError) => setActionError({ sellerId: sid, message: mutationError.message }) }
                      )
                    }
                  }} disabled={setSellerStatus.isPending || !applicationComplete || !reviewComplete}
                    className="text-sm px-3 py-1.5 bg-emerald-600 text-white rounded-lg disabled:opacity-50 flex items-center gap-1"><Check size={14} /> Approve</button>
                  <button onClick={() => { if (!sid) return; if (window.confirm(`Reject ${s?.shopName}?`)) setSellerStatus.mutate({ key: adminKey, id: sid, status: "rejected" }) }} disabled={setSellerStatus.isPending}
                    className="text-sm px-3 py-1.5 bg-red-600 text-white rounded-lg disabled:opacity-50 flex items-center gap-1"><X size={14} /> Reject</button>
                </div>
              )}
              {status === 'pending' && s?.identity?.status !== 'approved' && !s?.identityCheckedAt && <p className="mt-2 text-xs font-semibold text-amber-700">Accept the protected identity record before approving this shop.</p>}
              {status === "approved" && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {s?.plan?.tier !== 'pro' ? (
                    <button onClick={() => {
                      if (!sid) return
                      const reference = window.prompt(`Enter the confirmed payment reference for ${s?.shopName}. Seller Pro is UGX ${Number(s?.plan?.proMonthlyFee ?? 30000).toLocaleString()} for 30 days.`)
                      if (reference?.trim()) setSellerPlan.mutate({ key: adminKey, sellerId: sid, plan: 'pro', months: 1, paymentReference: reference.trim() })
                    }} disabled={setSellerPlan.isPending}
                      className="text-sm px-3 py-1.5 bg-violet-600 text-white rounded-lg disabled:opacity-50">Activate Seller Pro</button>
                  ) : (
                    <>
                      <button onClick={() => {
                        if (!sid) return
                        const reference = window.prompt(`Enter the confirmed renewal payment reference for ${s?.shopName}. This adds 30 days.`)
                        if (reference?.trim()) setSellerPlan.mutate({ key: adminKey, sellerId: sid, plan: 'pro', months: 1, paymentReference: reference.trim() })
                      }} disabled={setSellerPlan.isPending}
                        className="text-sm px-3 py-1.5 bg-violet-600 text-white rounded-lg disabled:opacity-50">Extend Pro 30 days</button>
                      <button onClick={() => {
                        if (!sid) return
                        if (window.confirm(`Return ${s?.shopName} to the free seller plan?`)) setSellerPlan.mutate({ key: adminKey, sellerId: sid, plan: 'free', months: 1 })
                      }} disabled={setSellerPlan.isPending}
                        className="text-sm px-3 py-1.5 bg-neutral-700 text-white rounded-lg disabled:opacity-50">Return to Free</button>
                    </>
                  )}
                  {!s?.verified ? (
                    <button onClick={() => {
                      if (!sid || !applicationComplete || !checks.identityReviewed || !checks.locationReviewed) return
                      if (window.confirm(`Award the blue tick to ${s?.shopName}? Confirm only after checking the owner's identity details and business location.`)) {
                        setSellerVerification.mutate({ key: adminKey, id: sid, verified: true, identityChecked: true, locationChecked: true })
                      }
                    }} disabled={setSellerVerification.isPending || !applicationComplete || !checks.identityReviewed || !checks.locationReviewed}
                      className="text-sm px-3 py-1.5 bg-sky-600 text-white rounded-lg disabled:opacity-50 flex items-center gap-1"><CheckCircle size={14} /> Award blue tick</button>
                  ) : (
                    <button onClick={() => {
                      if (!sid) return
                      if (window.confirm(`Revoke the blue tick from ${s?.shopName}?`)) {
                        setSellerVerification.mutate({ key: adminKey, id: sid, verified: false, identityChecked: false, locationChecked: false })
                      }
                    }} disabled={setSellerVerification.isPending}
                      className="text-sm px-3 py-1.5 bg-slate-600 text-white rounded-lg disabled:opacity-50">Revoke blue tick</button>
                  )}
                  <button onClick={() => { if (!sid) return; if (window.confirm(`Suspend ${s?.shopName}? They won't be able to list new items.`)) setSellerStatus.mutate({ key: adminKey, id: sid, status: "suspended" }) }} disabled={setSellerStatus.isPending}
                    className="text-sm px-3 py-1.5 bg-amber-600 text-white rounded-lg disabled:opacity-50 flex items-center gap-1"><AlertTriangle size={14} /> Suspend</button>
                  <button onClick={() => { if (!sid) return; if (window.confirm(`TERMINATE ${s?.shopName}? This is permanent!`)) setSellerStatus.mutate({ key: adminKey, id: sid, status: "terminated" }) }} disabled={setSellerStatus.isPending}
                    className="text-sm px-3 py-1.5 bg-red-700 text-white rounded-lg disabled:opacity-50 flex items-center gap-1"><X size={14} /> Terminate</button>
                </div>
              )}
              {(status === "suspended" || status === "terminated") && (
                <div className="mt-3 flex gap-2">
                  <button onClick={() => { if (!sid) return; if (window.confirm(`Reinstate ${s?.shopName}?`)) setSellerStatus.mutate({ key: adminKey, id: sid, status: "approved" }) }} disabled={setSellerStatus.isPending}
                    className="text-sm px-3 py-1.5 bg-emerald-600 text-white rounded-lg disabled:opacity-50 flex items-center gap-1"><Check size={14} /> Reinstate</button>
                </div>
              )}
              {actionError?.sellerId === sid && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{actionError.message}</p>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ============================================
// LISTINGS
// ============================================
function Listings({ adminKey }: { adminKey: string }) {
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "approved" | "rejected" | "suspended" | "terminated">("all")
  const { data, isLoading, error, refetch } = trpc.admin.listings.useQuery(
    { key: adminKey, search: search || undefined, status: statusFilter === "all" ? undefined : statusFilter },
    { enabled: !!adminKey }
  )
  const setListingStatus = trpc.admin.setListingStatus.useMutation({ onSuccess: () => refetch() })
  const list = (data as any[]) ?? []
  if (isLoading) return <Loading />
  if (error) return <QueryError title="Failed to load listings" error={error.message} onRetry={() => refetch()} />
  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by product name or seller..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-neutral-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500" />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)}
          className="px-3 py-2 rounded-lg border border-neutral-200 text-sm bg-white">
          <option value="all">All Status</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option>
        </select>
      </div>
      {setListingStatus.error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{setListingStatus.error.message}</p>}
      <div className="space-y-3">
        {list.length === 0 && <p className="text-neutral-500">No listings found.</p>}
        {list.map((l: any) => {
          const lid = Number(l?.id ?? 0)
          const status = String(l?.status ?? "pending")
          return (
            <div key={lid || Math.random()} className="bg-white rounded-xl border border-neutral-200 p-4">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="font-bold text-sm">{l?.name ?? "Unnamed"}</span>
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${SELLER_STATUS_COLORS[status] || SELLER_STATUS_COLORS.pending}`}>{status}</span>
                {l?.sellerVerified && <span className="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 font-medium flex items-center gap-1"><CheckCircle size={12} /> Verified Seller</span>}
              </div>
              <p className="text-sm text-neutral-600">UGX {Number(l?.price ?? 0).toLocaleString()} · by {l?.sellerName ?? "-"}</p>
              <div className="mt-3 max-w-md">
                <ProductGallery key={`${lid}-${l.photoRevision}`} name={l.name || 'Seller listing'} images={readListingPhotos(l.imageData, l.imageGallery)} />
                {!['suspended', 'terminated'].includes(status) && <ListingPhotoManager listing={l} adminKey={adminKey} onSaved={() => { void refetch() }} />}
              </div>
              <p className="mt-2 text-sm">{readSizes(l?.sizeOptions).map(size => `${size.label}: ${size.stock}`).join(' · ')}</p>
              {l?.isBranded && (
                <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                  <p><b>Branded item:</b> {l?.brandName || 'Brand not supplied'}</p>
                  <p className="mt-1"><b>Seller evidence:</b> {l?.authenticityEvidence || 'No authenticity evidence supplied'}</p>
                  <p className="mt-1 text-amber-700">Approval records that evidence was reviewed; it does not guarantee authenticity.</p>
                </div>
              )}
              {status === "pending" && (
                <div className="mt-3 flex gap-2">
                  <button onClick={() => { if (!lid) return; if (window.confirm(`Approve "${l?.name}"?`)) setListingStatus.mutate({ key: adminKey, id: lid, status: "approved", expectedPhotoRevision: l.photoRevision }) }} disabled={setListingStatus.isPending}
                    className="text-sm px-3 py-1.5 bg-emerald-600 text-white rounded-lg disabled:opacity-50 flex items-center gap-1"><Check size={14} /> Approve</button>
                  <button onClick={() => { if (!lid) return; if (window.confirm(`Reject "${l?.name}"?`)) setListingStatus.mutate({ key: adminKey, id: lid, status: "rejected", expectedPhotoRevision: l.photoRevision }) }} disabled={setListingStatus.isPending}
                    className="text-sm px-3 py-1.5 bg-red-600 text-white rounded-lg disabled:opacity-50 flex items-center gap-1"><X size={14} /> Reject</button>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ============================================
// ORDERS
// ============================================
class OrderErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean; error: string }> {
  constructor(props: { children: React.ReactNode }) { super(props); this.state = { hasError: false, error: "" } }
  static getDerivedStateFromError(error: any) { return { hasError: true, error: String(error?.message || error) } }
  render() {
    if (this.state.hasError) {
      return (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4">
          <div className="flex items-center gap-2 text-red-700 font-medium"><AlertTriangle size={16} /><span>Orders failed to load</span></div>
          <p className="text-sm text-red-600 mt-1">{this.state.error}</p>
          <button onClick={() => this.setState({ hasError: false, error: "" })} className="mt-2 text-sm px-3 py-1.5 bg-red-600 text-white rounded-lg font-medium">Retry</button>
        </div>
      )
    }
    return this.props.children
  }
}

function Orders({ adminKey }: { adminKey: string }) {
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const [search, setSearch] = useState("")
  const { data, isLoading, error, refetch } = trpc.admin.orders.useQuery(
    { key: adminKey, status: statusFilter === "all" ? undefined : statusFilter as typeof ORDER_STATUSES[number], search: search || undefined },
    { enabled: !!adminKey, retry: false }
  )
  const setStatus = trpc.admin.setOrderStatus.useMutation({ onSuccess: () => refetch() })
  const setPaymentStatus = trpc.admin.setPaymentStatus.useMutation({ onSuccess: () => refetch() })
  const list = (data as any)?.orders ?? (data as any[]) ?? []
  if (isLoading) return <Loading />
  if (error) return <QueryError title="Orders could not load" error={error.message} onRetry={() => refetch()} />
  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search orders..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-neutral-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500" />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-neutral-200 text-sm bg-white">
          <option value="all">All Status</option>
          {ORDER_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
      </div>
      <div className="space-y-3">
        {list.length === 0 && <p className="text-neutral-500">No orders found.</p>}
        {list.map((o: any) => {
          if (!o) return null
          const oid = Number(o?.id ?? 0)
          const status = String(o?.status ?? "placed")
          const canCancel = status !== "cancelled" && status !== "delivered"
          return (
            <div key={oid || Math.random()} className="bg-white rounded-xl border border-neutral-200 p-4">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="font-mono font-bold text-sm">{o?.code ?? `#${oid}`}</span>
                <StatusBadge status={status} />
                <PaymentBadge status={o?.paymentStatus} />
              </div>
              <p className="font-extrabold text-lg mb-1">UGX {Number(o?.total ?? 0).toLocaleString()}</p>
              <p className="text-sm text-neutral-600">{o?.customerName ?? "-"} · {o?.phone ?? "-"} · {String(o?.address ?? "").slice(0,60)} · {o?.createdAt ? new Date(o.createdAt).toLocaleString("en-UG") : "-"}</p>
              <div className="mt-3 overflow-hidden rounded-lg border border-neutral-200 text-xs">
                {(o?.items ?? []).map((item: any) => (
                  <div key={item.id} className="flex flex-wrap justify-between gap-2 border-b border-neutral-100 px-3 py-2 last:border-0">
                    <span><b>{item.name}</b>{item.size ? ` · Size: ${item.size}` : ''}{item.configuration ? ` · ${item.configuration}` : ''} · {item.qty} × UGX {Number(item.price).toLocaleString()} · {item.itemType === 'listing' ? 'Seller listing' : item.itemType}</span>
                    <span className="text-neutral-500">Commission UGX {Number(item.commissionFee ?? 0).toLocaleString()} · Seller net UGX {Number(item.sellerNet ?? 0).toLocaleString()}</span>
                  </div>
                ))}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-neutral-50 p-3 text-xs sm:grid-cols-4">
                <span>Subtotal<br/><b>UGX {Number(o?.subtotal ?? 0).toLocaleString()}</b></span>
                <span>Delivery<br/><b>UGX {Number(o?.deliveryFee ?? 0).toLocaleString()}</b></span>
                <span>Commission<br/><b>UGX {Number(o?.commissionFee ?? 0).toLocaleString()}</b></span>
                <span>Payment<br/><b>{String(o?.paymentMethod ?? '-').replaceAll('_', ' ')}</b></span>
              </div>
              {(o?.payments ?? []).length > 0 && (
                <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-950">
                  <p className="font-bold">Pesapal reconciliation</p>
                  {(o.payments ?? []).map((payment: any) => (
                    <div key={payment.id} className="mt-2 border-t border-sky-100 pt-2 first:border-0 first:pt-0">
                      <p><b>{payment.status}</b> · {payment.currency} {Number(payment.amount).toLocaleString()} · {payment.paymentMethod || 'method pending'}</p>
                      <p className="break-all text-sky-800">Merchant: {payment.merchantReference}{payment.confirmationCode ? ` · Confirmation: ${payment.confirmationCode}` : ''}</p>
                      {payment.paymentAccountMasked && <p>Account: {payment.paymentAccountMasked}</p>}
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                  <select value={status} onChange={(event) => setStatus.mutate({ key: adminKey, id: oid, status: event.target.value as typeof ORDER_STATUSES[number] })} disabled={setStatus.isPending} className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm">
                    {ORDER_STATUSES.map((value) => <option key={value} value={value}>{STATUS_LABEL[value]}</option>)}
                  </select>
                  <select value={o?.paymentStatus ?? 'unpaid'} onChange={(event) => setPaymentStatus.mutate({ key: adminKey, id: oid, status: event.target.value as 'unpaid' | 'pending_confirmation' | 'paid' })} disabled={setPaymentStatus.isPending} className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm">
                    <option value="unpaid">Unpaid</option><option value="pending_confirmation">Confirming</option><option value="paid">Paid</option>
                  </select>
                  {canCancel && <button onClick={() => { if (!oid) return; if (window.confirm('Cancel this order?')) setStatus.mutate({ key: adminKey, id: oid, status: 'cancelled' }) }} disabled={setStatus.isPending}
                    className="text-sm px-3 py-1.5 bg-red-600 text-white rounded-lg disabled:opacity-50">Cancel order</button>
                  }
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ============================================
// ACCOUNTS
// ============================================
function Accounts({ adminKey }: { adminKey: string }) {
  const { data: accountsData, isLoading, error, refetch } = trpc.admin.accounts.useQuery({ key: adminKey }, { enabled: !!adminKey })
  const { data: commissionData, isLoading: cLoading, error: cError } = trpc.admin.commissionBreakdown.useQuery({ key: adminKey }, { enabled: !!adminKey })
  if (isLoading || cLoading) return <Loading />
  if (cError) return <QueryError title="Commission data could not load" error={cError.message} onRetry={() => refetch()} />
  if (error) return <QueryError title="Failed to load accounts" error={error.message} onRetry={() => refetch()} />
  const a = (accountsData as any) ?? {}
  const c = (commissionData as any) ?? {}
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card title="Total Revenue" value={`UGX ${(a?.totalRevenue ?? 0).toLocaleString()}`} icon={DollarSign} color="green" />
        <Card title="Total Commission" value={`UGX ${(a?.totalCommission ?? 0).toLocaleString()}`} icon={TrendingUp} color="blue" />
        <Card title="Net Payout" value={`UGX ${(a?.netPayout ?? 0).toLocaleString()}`} icon={CreditCard} color="purple" />
        <Card title="Pending Payouts" value={`UGX ${(a?.pendingPayouts ?? 0).toLocaleString()}`} icon={TrendingDown} color="amber" />
      </div>
      <div className="bg-white rounded-xl border border-neutral-200 p-4">
        <h3 className="font-semibold text-sm mb-3">Commission Breakdown</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-neutral-200"><th className="text-left py-2 px-3 text-neutral-500 font-medium">Seller</th><th className="text-right py-2 px-3 text-neutral-500 font-medium">Sales</th><th className="text-right py-2 px-3 text-neutral-500 font-medium">Commission</th><th className="text-right py-2 px-3 text-neutral-500 font-medium">Net</th></tr></thead>
            <tbody>
              {(c?.breakdown ?? []).length === 0 && <tr><td colSpan={4} className="py-4 text-center text-neutral-400">No commission data yet.</td></tr>}
              {(c?.breakdown ?? []).map((item: any, i: number) => (
                <tr key={i} className="border-b border-neutral-100">
                  <td className="py-2 px-3">{item?.sellerName ?? "-"}</td>
                  <td className="py-2 px-3 text-right">UGX {(item?.totalSales ?? 0).toLocaleString()}</td>
                  <td className="py-2 px-3 text-right text-emerald-600">UGX {(item?.commission ?? 0).toLocaleString()}</td>
                  <td className="py-2 px-3 text-right font-medium">UGX {(item?.net ?? 0).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

// ============================================
// PAYOUTS
// ============================================
function Payouts({ adminKey }: { adminKey: string }) {
  const [subTab, setSubTab] = useState<"pending" | "history">("pending")
  const { data: pData, isLoading: pLoading, error: pError, refetch: pRefetch } = trpc.admin.pendingPayouts.useQuery({ key: adminKey }, { enabled: !!adminKey })
  const { data: hData, isLoading: hLoading, error: hError, refetch: hRefetch } = trpc.admin.payoutHistory.useQuery({ key: adminKey, limit: 100 }, { enabled: !!adminKey })
  if (pLoading || hLoading) return <Loading />
  if (subTab === "pending" && pError) return <QueryError title="Failed to load pending payouts" error={pError.message} onRetry={() => pRefetch()} />
  if (subTab === "history" && hError) return <QueryError title="Failed to load history" error={hError.message} onRetry={() => hRefetch()} />
  const pending = (pData as any)?.pending ?? []
  const history = (hData as any)?.payouts ?? []
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <button onClick={() => setSubTab("pending")} className={`px-4 py-2 rounded-lg text-sm font-medium ${subTab === "pending" ? "bg-orange-500 text-white" : "bg-neutral-100 text-neutral-700"}`}>Pending ({pending.length})</button>
        <button onClick={() => setSubTab("history")} className={`px-4 py-2 rounded-lg text-sm font-medium ${subTab === "history" ? "bg-orange-500 text-white" : "bg-neutral-100 text-neutral-700"}`}>History ({history.length})</button>
      </div>
      <div className="space-y-3">
        {subTab === "pending" && pending.length === 0 && <p className="text-neutral-500">No pending payouts.</p>}
        {subTab === "pending" && pending.map((p: any, i: number) => (
          <div key={i} className="bg-white rounded-xl border border-neutral-200 p-4">
            <div className="flex justify-between items-start">
              <div>
                <p className="font-bold text-sm">{p?.seller_name ?? "Unknown"}</p>
                <p className="text-sm text-neutral-600">UGX {Number(p?.total_owed ?? 0).toLocaleString()} · {p?.payout_method ?? "Not configured"}</p>
                <p className="text-xs text-neutral-400 mt-1">{p?.order_count ?? 0} orders</p>
              </div>
              <p className="max-w-48 text-xs text-amber-800">Review settlement evidence and provider configuration before payment. Automatic transfers are not enabled from this view.</p>
            </div>
          </div>
        ))}
        {subTab === "history" && history.length === 0 && <p className="text-neutral-500">No payout history.</p>}
        {subTab === "history" && history.map((h: any, i: number) => (
          <div key={i} className="bg-white rounded-xl border border-neutral-200 p-4">
            <div className="flex justify-between items-start">
              <div>
                <p className="font-bold text-sm">{h?.sellerName ?? "Unknown"}</p>
                <p className="text-sm text-neutral-600">UGX {(h?.amount ?? 0).toLocaleString()}</p>
                <p className="text-xs text-neutral-400 mt-1">{h?.payoutNumber ?? "-"} · {h?.createdAt ? new Date(h.createdAt).toLocaleString() : "-"}</p>
              </div>
              <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${h?.status === "completed" ? "bg-emerald-100 text-emerald-700" : h?.status === "failed" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}>{h?.status ?? "pending"}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ============================================
// DELIVERIES
// ============================================
function Deliveries({ adminKey }: { adminKey: string }) {
  const [search, setSearch] = useState("")
  const { data, isLoading, error, refetch } = trpc.admin.deliveryPartners.useQuery({ key: adminKey, search: search || undefined }, { enabled: !!adminKey })
  const setStatus = trpc.admin.setDeliveryPartnerStatus.useMutation({ onSuccess: () => refetch() })
  if (isLoading) return <Loading />
  if (error) return <QueryError title="Failed to load delivery partners" error={error.message} onRetry={() => refetch()} />
  const deliveryData = (data as any) ?? {}
  const list = Array.isArray(deliveryData) ? deliveryData : Array.isArray(deliveryData.partners) ? deliveryData.partners : []
  return (
    <div className="space-y-4">
      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search delivery partners..."
          className="w-full pl-9 pr-3 py-2 rounded-lg border border-neutral-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500" />
      </div>
      <div className="space-y-3">
        {list.length === 0 && <p className="text-neutral-500">No delivery partners found.</p>}
        {list.map((p: any, i: number) => (
          <div key={i} className="bg-white rounded-xl border border-neutral-200 p-4">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="font-bold text-sm">{p?.fullName ?? p?.name ?? "Unknown"}</span>
              <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${SELLER_STATUS_COLORS[p?.status] || SELLER_STATUS_COLORS.pending}`}>{p?.status ?? "pending"}</span>
            </div>
            <p className="text-sm text-neutral-600">{p?.payout_method ?? "Not configured"} · {p?.vehicleType ?? "-"} · {p?.area ?? p?.zone ?? "-"}</p>
            {p?.status === "pending" && (
              <div className="mt-3 flex gap-2">
                <button onClick={() => { if (window.confirm(`Approve ${p?.fullName ?? p?.name}?`)) setStatus.mutate({ key: adminKey, id: Number(p?.id), status: "approved" }) }} disabled={setStatus.isPending}
                  className="text-sm px-3 py-1.5 bg-emerald-600 text-white rounded-lg disabled:opacity-50 flex items-center gap-1"><Check size={14} /> Approve</button>
                <button onClick={() => { if (window.confirm(`Reject ${p?.fullName ?? p?.name}?`)) setStatus.mutate({ key: adminKey, id: Number(p?.id), status: "rejected" }) }} disabled={setStatus.isPending}
                  className="text-sm px-3 py-1.5 bg-red-600 text-white rounded-lg disabled:opacity-50 flex items-center gap-1"><X size={14} /> Reject</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

// ============================================
// RETURNS
// ============================================
function Returns({ adminKey }: { adminKey: string }) {
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const { data, isLoading, error, refetch } = trpc.admin.returns.useQuery({ key: adminKey, status: statusFilter === "all" ? undefined : statusFilter }, { enabled: !!adminKey })
  const updateReturn = trpc.admin.updateReturnStatus.useMutation({ onSuccess: () => refetch() })
  if (isLoading) return <Loading />
  if (error) return <QueryError title="Failed to load returns" error={error.message} onRetry={() => refetch()} />
  const list = (data as any[]) ?? []
  const rColors: Record<string, string> = { requested: "bg-amber-100 text-amber-700", approved: "bg-blue-100 text-blue-700", rejected: "bg-red-100 text-red-700", picked_up: "bg-sky-100 text-sky-700", refunded: "bg-emerald-100 text-emerald-700", closed: "bg-neutral-100 text-neutral-700" }
  return (
    <div className="space-y-4">
      <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-2 rounded-lg border border-neutral-200 text-sm bg-white w-full sm:w-auto">
        <option value="all">All Status</option>
        {["requested","approved","rejected","picked_up","refunded","closed"].map(s => <option key={s} value={s}>{s.replace("_", " ").toUpperCase()}</option>)}
      </select>
      <div className="space-y-3">
        {list.length === 0 && <p className="text-neutral-500">No returns found.</p>}
        {list.map((r: any, i: number) => (
          <div key={i} className="bg-white rounded-xl border border-neutral-200 p-4">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="font-bold text-sm">Order #{r?.orderId ?? r?.orderCode ?? "-"}</span>
              <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${rColors[r?.status] || rColors.requested}`}>{r?.status ?? "requested"}</span>
            </div>
            <p className="text-sm text-neutral-600">{r?.customerName ?? "-"} · {r?.customerPhone ?? "-"}</p>
            <p className="text-sm text-neutral-600 mt-1"><strong>Reason:</strong> {r?.reason ?? "-"}</p>
            <p className="text-sm text-neutral-600"><strong>Refund:</strong> UGX {(r?.refundAmount ?? 0).toLocaleString()}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {r?.status === "requested" && (
                <><button onClick={() => { if (window.confirm("Approve return?")) updateReturn.mutate({ key: adminKey, id: Number(r?.id), status: "approved" }) }} disabled={updateReturn.isPending}
                  className="text-sm px-3 py-1.5 bg-blue-600 text-white rounded-lg disabled:opacity-50">Approve</button>
                  <button onClick={() => { if (window.confirm("Reject return?")) updateReturn.mutate({ key: adminKey, id: Number(r?.id), status: "rejected" }) }} disabled={updateReturn.isPending}
                    className="text-sm px-3 py-1.5 bg-red-600 text-white rounded-lg disabled:opacity-50">Reject</button></>
              )}
              {r?.status === "approved" && (
                <button onClick={() => { if (window.confirm("Mark picked up?")) updateReturn.mutate({ key: adminKey, id: Number(r?.id), status: "picked_up" }) }} disabled={updateReturn.isPending}
                  className="text-sm px-3 py-1.5 bg-sky-600 text-white rounded-lg disabled:opacity-50">Mark Picked Up</button>
              )}
              {r?.status === "picked_up" && (
                <button onClick={() => { const reference = window.prompt("Enter the verified manual refund transaction/reference. This records proof; it does not send money."); if (reference?.trim()) updateReturn.mutate({ key: adminKey, id: Number(r?.id), status: "refunded", adminNotes: `Manual refund reference: ${reference.trim()}` }) }} disabled={updateReturn.isPending}
                  className="text-sm px-3 py-1.5 bg-emerald-600 text-white rounded-lg disabled:opacity-50">Record manual refund</button>
              )}
              {r?.status === "refunded" && (
                <button onClick={() => { if (window.confirm("Close return?")) updateReturn.mutate({ key: adminKey, id: Number(r?.id), status: "closed" }) }} disabled={updateReturn.isPending}
                  className="text-sm px-3 py-1.5 bg-neutral-600 text-white rounded-lg disabled:opacity-50">Close</button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ============================================
// SELLER ADS
// ============================================
function SellerAds({ adminKey }: { adminKey: string }) {
  const { data, isLoading, error, refetch } = trpc.admin.adBookings.useQuery({ key: adminKey }, { enabled: !!adminKey })
  const setAdStatus = trpc.admin.setAdBookingStatus.useMutation({ onSuccess: () => refetch() })
  if (isLoading) return <Loading />
  if (error) return <QueryError title="Failed to load ad bookings" error={error.message} onRetry={() => refetch()} />
  const ads = (data as any)?.rows ?? []
  const adColors: Record<string, string> = { booked: "bg-amber-100 text-amber-700", paid: "bg-blue-100 text-blue-700", active: "bg-emerald-100 text-emerald-700", completed: "bg-neutral-100 text-neutral-700", cancelled: "bg-red-100 text-red-700" }
  return (
    <div className="space-y-3">
      {ads.length === 0 && <p className="text-neutral-500">No ad bookings found.</p>}
      {ads.map((a: any, i: number) => (
        <div key={i} className="bg-white rounded-xl border border-neutral-200 p-4">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="font-bold text-sm">{a?.sellerName ?? "Unknown"}</span>
            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${adColors[a?.status] || adColors.booked}`}>{a?.status ?? "booked"}</span>
          </div>
          <p className="text-sm text-neutral-600">{a?.planType ?? "-"} · UGX {(a?.amount ?? 0).toLocaleString()}</p>
          <p className="text-xs text-neutral-400 mt-1">{a?.startDate ? new Date(a.startDate).toLocaleDateString() : "-"} → {a?.endDate ? new Date(a.endDate).toLocaleDateString() : "-"}</p>
          {a?.status === "booked" && (
            <div className="mt-3 flex gap-2">
              <button onClick={() => { if (window.confirm("Mark as paid?")) setAdStatus.mutate({ key: adminKey, id: Number(a?.id), status: "paid" }) }} disabled={setAdStatus.isPending}
                className="text-sm px-3 py-1.5 bg-blue-600 text-white rounded-lg disabled:opacity-50">Mark Paid</button>
              <button onClick={() => { if (window.confirm("Cancel ad?")) setAdStatus.mutate({ key: adminKey, id: Number(a?.id), status: "cancelled" }) }} disabled={setAdStatus.isPending}
                className="text-sm px-3 py-1.5 bg-red-600 text-white rounded-lg disabled:opacity-50">Cancel</button>
            </div>
          )}
          {a?.status === "paid" && (
            <button onClick={() => { if (window.confirm("Activate ad?")) setAdStatus.mutate({ key: adminKey, id: Number(a?.id), status: "active" }) }} disabled={setAdStatus.isPending}
              className="mt-3 text-sm px-3 py-1.5 bg-emerald-600 text-white rounded-lg disabled:opacity-50">Activate</button>
          )}
        </div>
      ))}
    </div>
  )
}

// ============================================
// AFFILIATES
// ============================================
function Affiliates({ adminKey }: { adminKey: string }) {
  const { data, isLoading, error, refetch } = trpc.admin.affiliates.useQuery({ key: adminKey }, { enabled: !!adminKey })
  if (isLoading) return <Loading />
  if (error) return <QueryError title="Failed to load affiliates" error={error.message} onRetry={() => refetch()} />
  const list = (data as any[]) ?? []
  return (
    <div className="space-y-3">
      {list.length === 0 && <p className="text-neutral-500">No affiliates found.</p>}
      {list.map((a: any, i: number) => (
        <div key={i} className="bg-white rounded-xl border border-neutral-200 p-4">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="font-bold text-sm">{a?.name ?? a?.code ?? "Unknown"}</span>
            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${a?.status === "active" ? "bg-emerald-100 text-emerald-700" : "bg-neutral-100 text-neutral-700"}`}>{a?.status ?? "inactive"}</span>
          </div>
          <p className="text-sm text-neutral-600">{a?.email ?? "-"} · {a?.phone ?? "-"}</p>
          <p className="text-xs text-neutral-400 mt-1">Code: {a?.referralCode ?? "-"} · Clicks: {a?.clicks ?? 0} · Conversions: {a?.conversions ?? 0}</p>
          <p className="text-sm text-neutral-600 mt-1">Earnings: <span className="font-medium text-emerald-600">UGX {(a?.earnings ?? 0).toLocaleString()}</span></p>
        </div>
      ))}
    </div>
  )
}

// ============================================
// MARKETING CONSENT
// ============================================
function MarketingSubscribers({ adminKey }: { adminKey: string }) {
  const { data, isLoading, error, refetch } = trpc.admin.marketingSubscribers.useQuery({ key: adminKey }, { enabled: !!adminKey })
  if (isLoading) return <Loading />
  if (error) return <QueryError title="Failed to load marketing subscribers" error={error.message} onRetry={() => refetch()} />
  const rows = data?.rows ?? []
  const totals = data?.totals ?? { subscribers: 0, email: 0, whatsapp: 0 }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card title="Active subscribers" value={String(totals.subscribers)} icon={Users} color="green" />
        <Card title="Email opt-ins" value={String(totals.email)} icon={Mail} color="blue" />
        <Card title="WhatsApp opt-ins" value={String(totals.whatsapp)} icon={MessageCircle} color="green" />
      </div>
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        This is the channel consent register. Check email configuration and delivery history in Notifications; send approved email campaigns through Marketing Deals. WhatsApp consent alone does not activate a messaging provider.
      </div>
      <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white">
        <div className="border-b border-neutral-200 p-4"><h3 className="font-semibold">Subscriber consent register</h3><p className="mt-1 text-xs text-neutral-500">Only active channel opt-ins should receive promotional campaigns.</p></div>
        {rows.length === 0 ? <p className="p-6 text-sm text-neutral-500">No marketing subscribers yet.</p> : (
          <div className="divide-y divide-neutral-100">
            {rows.map((row) => (
              <div key={row.id} className="grid gap-2 p-4 text-sm sm:grid-cols-[1fr_1fr_auto] sm:items-center">
                <div className="min-w-0"><p className="truncate font-semibold">{row.name || 'UGSouq shopper'}</p><p className="truncate text-xs text-neutral-500">{row.email || 'No email'} · {row.phone || 'No WhatsApp number'}</p></div>
                <div className="flex flex-wrap gap-2"><span className={`rounded-full px-2 py-1 text-[11px] font-bold ${row.emailOptIn ? 'bg-blue-50 text-blue-700' : 'bg-neutral-100 text-neutral-400'}`}>Email {row.emailOptIn ? 'active' : 'off'}</span><span className={`rounded-full px-2 py-1 text-[11px] font-bold ${row.whatsappOptIn ? 'bg-emerald-50 text-emerald-700' : 'bg-neutral-100 text-neutral-400'}`}>WhatsApp {row.whatsappOptIn ? 'active' : 'off'}</span></div>
                <div className="text-xs text-neutral-400 sm:text-right"><p>{row.consentSource}</p><p>{new Date(row.consentedAt).toLocaleDateString()}</p></div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ============================================
// AUDIT LOG
// ============================================
function AuditLog({ adminKey }: { adminKey: string }) {
  const { data, isLoading, error, refetch } = trpc.admin.auditLog.useQuery({ key: adminKey }, { enabled: !!adminKey })
  if (isLoading) return <Loading />
  if (error) return <QueryError title="Failed to load audit log" error={error.message} onRetry={() => refetch()} />
  const logs = (data as any[]) ?? []
  const actionColors: Record<string, string> = {
    order_cancelled: "bg-red-100 text-red-700", order_status_changed: "bg-blue-100 text-blue-700",
    seller_approved: "bg-emerald-100 text-emerald-700", seller_rejected: "bg-red-100 text-red-700",
    listing_approved: "bg-emerald-100 text-emerald-700", listing_rejected: "bg-red-100 text-red-700",
    payout_processed: "bg-purple-100 text-purple-700", settings_changed: "bg-amber-100 text-amber-700",
  }
  return (
    <div className="space-y-3">
      {logs.length === 0 && <p className="text-neutral-500">No audit entries found.</p>}
      {logs.map((log: any, i: number) => (
        <div key={i} className="bg-white rounded-xl border border-neutral-200 p-4">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${actionColors[log?.action] || "bg-neutral-100 text-neutral-700"}`}>{log?.action ?? "unknown"}</span>
            <span className="text-xs text-neutral-400">{log?.createdAt ? new Date(log.createdAt).toLocaleString() : "-"}</span>
          </div>
          <p className="text-sm text-neutral-700">{log?.description ?? "-"}</p>
          <p className="text-xs text-neutral-400 mt-1">By: {log?.adminName ?? log?.adminKey?.slice(0, 8) ?? "system"}</p>
        </div>
      ))}
    </div>
  )
}

// ============================================
// SETTINGS
// ============================================
function AdminSettings({ adminKey }: { adminKey: string }) {
  const { data: settingsData, isLoading, error, refetch } = trpc.admin.settings.useQuery({ key: adminKey }, { enabled: !!adminKey })
  const updateSettings = trpc.admin.updateSettings.useMutation({ onSuccess: () => refetch() })
  const [form, setForm] = useState<Record<string, any>>({})
  React.useEffect(() => { if (settingsData) setForm(settingsData as Record<string, any>) }, [settingsData])
  if (isLoading) return <Loading />
  if (error) return <QueryError title="Failed to load settings" error={error.message} onRetry={() => refetch()} />
  const handleChange = (key: string, value: any) => setForm(prev => ({ ...prev, [key]: value }))
  const handleSave = () => updateSettings.mutate({ key: adminKey, ...form })
  const fields = [
    { key: "platformName", label: "Platform Name", type: "text" },
    { key: "platformEmail", label: "Support Email", type: "text" },
  ]
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <h3 className="font-bold">Seller commercial policy</h3>
          <p className="mt-2 text-sm text-neutral-600"><b>Free:</b> 7 listing slots · 7% commission</p>
          <p className="mt-1 text-sm text-neutral-600"><b>Seller Pro:</b> UGX 30,000 / 30 days · 50 listing slots · 5% commission</p>
          <p className="mt-2 text-xs text-neutral-500">Plans are activated from the Sellers tab after payment confirmation. Verification and advertising are separate.</p>
        </div>
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <h3 className="font-bold">Checkout accounting</h3>
          <p className="mt-2 text-sm text-neutral-600">Commission is calculated per seller line. Delivery is excluded and follows the regional checkout schedule.</p>
          <p className="mt-2 text-xs text-neutral-500">Changing an order later does not rewrite the original seller rate or net amount.</p>
        </div>
      </div>
      <div className="bg-white rounded-xl border border-neutral-200 p-4 space-y-4">
        {fields.map(f => (
          <div key={f.key}>
            <label className="block text-sm font-medium text-neutral-700 mb-1">{f.label}</label>
            <input type={f.type === "number" ? "number" : "text"} value={form[f.key] ?? ""}
              onChange={(e) => handleChange(f.key, f.type === "number" ? Number(e.target.value) : e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-neutral-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500" />
          </div>
        ))}
        <button onClick={handleSave} disabled={updateSettings.isPending}
          className="w-full py-2.5 bg-orange-500 text-white rounded-lg font-medium text-sm hover:bg-orange-600 transition disabled:opacity-50 flex items-center justify-center gap-2">
          <Save size={16} /> {updateSettings.isPending ? "Saving..." : "Save Settings"}
        </button>
      </div>
    </div>
  )
}

// ============================================
// MAIN ADMIN PAGE
// ============================================
export default function Admin() {
  const navigate = useNavigate()
  const location = useLocation()
  const requestedTab = new URLSearchParams(location.search).get('tab') || 'overview'
  const [tab, setTab] = useState(requestedTab)
  const [adminKey, setAdminKey] = useState(getAdminSessionKey)
  const [keyInput, setKeyInput] = useState("")
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [loginError, setLoginError] = useState('')
  const utils = trpc.useUtils()
  const verifyLogin = trpc.admin.login.useMutation({
    onSuccess: (_result, input) => { setAdminSessionKey(input.key); setAdminKey(input.key); setKeyInput(''); setLoginError('') },
    onError: () => setLoginError('Sign-in failed. Check your administrator key and try again.'),
  })

  const { data: stats, error: statsError, refetch: refetchStats } = trpc.admin.stats.useQuery(
    { key: adminKey }, { enabled: !!adminKey, retry: false }
  )

  useEffect(() => {
    setTab(ADMIN_TAB_IDS.has(requestedTab) ? requestedTab : 'overview')
  }, [requestedTab])

  const login = () => {
    if (keyInput.trim()) {
      setLoginError('')
      verifyLogin.mutate({ key: keyInput.trim() })
    }
  }

  const logout = () => {
    clearAdminSessionKey()
    utils.invalidate()
    setAdminKey("")
    setKeyInput("")
  }

  const openTab = (nextTab: string) => {
    setTab(nextTab)
    setSidebarOpen(false)
    navigate(`/admin/operations?tab=${encodeURIComponent(nextTab)}`)
  }

  if (!adminKey) {
    return (
      <div className="min-h-screen bg-neutral-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-neutral-200 shadow-sm p-8 w-full max-w-sm">
          <div className="flex items-center gap-2 mb-6">
            <div className="w-8 h-8 bg-orange-500 rounded-lg flex items-center justify-center"><Store size={16} className="text-white" /></div>
            <h1 className="text-lg font-bold">UG Souq Admin</h1>
          </div>
          <p className="text-sm text-neutral-600 mb-4">Enter your admin key to continue.</p>
          <input type="password" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && login()}
            placeholder="Admin key" className="w-full px-3 py-2 rounded-lg border border-neutral-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 mb-3" />
          <p role="alert" className="mb-2 text-sm text-red-700">{loginError}</p>
          <button onClick={login} disabled={!keyInput.trim() || verifyLogin.isPending} className="disabled:opacity-50 w-full py-2 bg-orange-500 text-white rounded-lg font-medium text-sm hover:bg-orange-600 transition">{verifyLogin.isPending ? 'Checking…' : 'Login'}</button>
          <button onClick={() => navigate("/")} className="w-full mt-2 py-2 text-neutral-600 text-sm hover:text-neutral-900">← Back to site</button>
        </div>
      </div>
    )
  }

  const tabs = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "sellers", label: "Sellers", icon: Store },
    { id: "listings", label: "Listings", icon: Package },
    { id: "orders", label: "Orders", icon: ShoppingCart },
    { id: "payments", label: "Payments", icon: CreditCard },
    { id: "customers", label: "Customers", icon: Users },
    { id: "healthcare", label: "Healthcare Review", icon: ShieldCheck },
    { id: "services", label: "Service Providers", icon: Users },
    { id: "plus", label: "UG Souq Plus", icon: ShieldCheck },
    { id: "accounts", label: "Financial Accounts", icon: Users },
    { id: "payouts", label: "Payouts", icon: CreditCard },
    { id: "deliveries", label: "Deliveries", icon: Truck },
    { id: "returns", label: "Returns", icon: RotateCcw },
    { id: "ads", label: "Seller Ads", icon: Megaphone },
    { id: "marketing", label: "Marketing", icon: Mail },
    { id: "notifications", label: "Notifications", icon: MessageCircle },
    { id: "affiliates", label: "Affiliates", icon: Link2 },
    { id: "audit", label: "Audit Log", icon: FileText },
    { id: "reports", label: "Reports", icon: TrendingUp },
    { id: "settings", label: "Settings", icon: Settings },
  ]

  return (
    <div className="min-h-screen bg-neutral-50 flex">
      {sidebarOpen && <div className="fixed inset-0 bg-black/40 z-40 lg:hidden" onClick={() => setSidebarOpen(false)} />}
      <aside className={`fixed lg:static inset-y-0 left-0 z-50 w-64 bg-white border-r border-neutral-200 transform transition-transform duration-200 lg:transform-none ${sidebarOpen ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="p-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-orange-500 rounded-lg flex items-center justify-center"><Store size={16} className="text-white" /></div>
            <span className="font-bold text-sm">UG Souq Admin</span>
          </div>
          <button onClick={() => setSidebarOpen(false)} className="lg:hidden p-1 text-neutral-500"><X size={18} /></button>
        </div>
        <nav className="px-3 py-2 space-y-1">
          {tabs.map((t) => (
            <button key={t.id} onClick={() => openTab(t.id)}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition ${tab === t.id ? "bg-neutral-100 text-neutral-900" : "text-neutral-600 hover:bg-neutral-50"}`}>
              <t.icon size={18} />{t.label}
            </button>
          ))}
          <button onClick={logout} className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-red-600 hover:bg-red-50 transition mt-4">
            <LogOut size={18} />Logout
          </button>
        </nav>
      </aside>

      <main className="flex-1 min-w-0">
        <header className="bg-white border-b border-neutral-200 px-4 py-3 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-2">
            <button onClick={() => setSidebarOpen(true)} className="lg:hidden p-1 text-neutral-500">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
            </button>
            <h2 className="font-semibold text-sm">{tabs.find((t) => t.id === tab)?.label}</h2>
          </div>
          <div className="text-xs font-medium text-emerald-700">Authenticated administrator</div>
        </header>

        <div className="p-4 lg:p-6 max-w-6xl mx-auto">
          {tab === "overview" && (
            <div className="space-y-6">
              {statsError ? (
                <QueryError title="Failed to load stats" error={statsError.message} onRetry={() => refetchStats()} />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <Card title="Total Orders" value={String((stats as any)?.orderCount ?? 0)} icon={ShoppingCart} />
                  <Card title="Revenue" value={`UGX ${((stats as any)?.revenue ?? 0).toLocaleString()}`} icon={CreditCard} color="green" />
                  <Card title="Sellers" value={String((stats as any)?.sellerCount ?? 0)} icon={Store} color="blue" />
                  <Card title="Products" value={String((stats as any)?.productCount ?? 0)} icon={Package} color="purple" />
                </div>
              )}
              <div className="bg-white rounded-xl border border-neutral-200 p-4">
                <h3 className="font-semibold text-sm mb-3">Quick Actions</h3>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => openTab("orders")} className="px-3 py-1.5 bg-neutral-900 text-white rounded-lg text-sm font-medium">View Orders</button>
                  <button onClick={() => openTab("sellers")} className="px-3 py-1.5 bg-neutral-100 text-neutral-900 rounded-lg text-sm font-medium">Review Sellers</button>
                  <button onClick={() => openTab("listings")} className="px-3 py-1.5 bg-neutral-100 text-neutral-900 rounded-lg text-sm font-medium">Review Listings</button>
                  <button onClick={() => openTab("payouts")} className="px-3 py-1.5 bg-neutral-100 text-neutral-900 rounded-lg text-sm font-medium">Process Payouts</button>
                </div>
              </div>
            </div>
          )}
          {tab === "sellers" && <Sellers adminKey={adminKey} />}
          {tab === "listings" && <><SizeInventoryPanel adminKey={adminKey} /><Listings adminKey={adminKey} /></>}
          {tab === "orders" && <OrderErrorBoundary><Orders adminKey={adminKey} /></OrderErrorBoundary>}
          {tab === "payments" && <PaymentsPanel adminKey={adminKey} />}
          {tab === "customers" && <BuyersPanel adminKey={adminKey} />}
          {tab === "healthcare" && <HealthcareAdminPanel adminKey={adminKey} />}
          {tab === "services" && <ServiceAdminPanel adminKey={adminKey} />}
          {tab === "plus" && <PlusMembersPanel adminKey={adminKey} />}
          {tab === "accounts" && <Accounts adminKey={adminKey} />}
          {tab === "payouts" && <Payouts adminKey={adminKey} />}
          {tab === "deliveries" && <Deliveries adminKey={adminKey} />}
          {tab === "returns" && <Returns adminKey={adminKey} />}
          {tab === "ads" && <SellerAds adminKey={adminKey} />}
          {tab === "marketing" && <MarketingSubscribers adminKey={adminKey} />}
          {tab === "notifications" && <NotificationsPanel adminKey={adminKey} />}
          {tab === "affiliates" && <Affiliates adminKey={adminKey} />}
          {tab === "audit" && <AuditLog adminKey={adminKey} />}
          {tab === "reports" && <ReportsPanel adminKey={adminKey} />}
          {tab === "settings" && <AdminSettings adminKey={adminKey} />}
        </div>
      </main>
    </div>
  )
}
