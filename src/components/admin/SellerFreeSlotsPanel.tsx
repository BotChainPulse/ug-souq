import { useState } from "react"
import { trpc } from "../../providers/trpc"

export default function SellerFreeSlotsPanel({ adminKey, sellerId, max, listings, preferred, onSaved }: {
  adminKey: string
  sellerId: number
  max: number
  listings: Array<{ id: number; name: string }>
  preferred: number[]
  onSaved: () => void
}) {
  const [draft, setDraft] = useState<number[] | null>(null)
  const selected = (draft ?? preferred).filter(id => listings.some(listing => listing.id === id))
  const save = trpc.admin.setSellerFreeSlots.useMutation({ onSuccess: () => { onSaved() } })

  return <details className="mt-3 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-xs text-neutral-700">
    <summary className="cursor-pointer font-semibold">Listings to keep visible on Free</summary>
    <p className="my-2">Record the seller’s choice of up to {max} listings. Any remaining slots go to their oldest approved listings.</p>
    <ul className="max-h-52 space-y-2 overflow-y-auto">
      {listings.map(({ id, name }) => <li key={id}><label className="flex items-center gap-2">
        <input type="checkbox" checked={selected.includes(id)} disabled={save.isPending || (!selected.includes(id) && selected.length >= max)}
          onChange={e => setDraft(e.target.checked ? [...selected, id] : selected.filter(item => item !== id))} />
        {name} (#{id})
      </label></li>)}
    </ul>
    <button type="button" className="mt-3 rounded-lg bg-neutral-800 px-3 py-2 font-bold text-white disabled:opacity-50"
      disabled={save.isPending || draft === null} onClick={() => save.mutate({ key: adminKey, sellerId, listingIds: selected })}>
      {save.isPending ? "Saving…" : `Save seller’s choice (${selected.length}/${max})`}
    </button>
    {save.error && <p role="alert" className="mt-2 text-red-700">{save.error.message}</p>}
    {save.isSuccess && <p role="status" className="mt-2 text-emerald-700">Seller’s choice saved.</p>}
  </details>
}
