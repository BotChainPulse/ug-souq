import { useState } from 'react'
import { trpc } from '../../providers/trpc'

const statusColors: Record<string, string> = {
  requested: 'bg-amber-100 text-amber-700',
  approved: 'bg-blue-100 text-blue-700',
  rejected: 'bg-red-100 text-red-700',
  picked_up: 'bg-sky-100 text-sky-700',
  refunded: 'bg-emerald-100 text-emerald-700',
  closed: 'bg-neutral-100 text-neutral-700',
}

export default function ReturnsPanel({ adminKey }: { adminKey: string }) {
  const [statusFilter, setStatusFilter] = useState('all')
  const { data, isLoading, isFetching, error, refetch } = trpc.admin.returns.useQuery(
    { key: adminKey, status: statusFilter === 'all' ? undefined : statusFilter },
    { enabled: !!adminKey },
  )
  const updateReturn = trpc.admin.updateReturnStatus.useMutation({
    // Never replay an administrative write automatically after reconnecting.
    retry: false,
    networkMode: 'always',
    onSuccess: () => refetch(),
  })

  const refreshStatus = async () => {
    const result = await refetch()
    // A lost response can hide a committed update. Read the server before retrying.
    if (!result.isError) updateReturn.reset()
  }

  if (isLoading) return <p role="status" className="p-8 text-center text-neutral-500">Loading returns…</p>
  if (error) return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      <p>Could not load returns. Refresh to try again.</p>
      <button onClick={() => void refreshStatus()} disabled={isFetching} className="mt-2 min-h-11 rounded-lg bg-red-600 px-4 font-semibold text-white disabled:opacity-50">Refresh returns</button>
    </div>
  )

  return (
    <div className="space-y-4">
      <label className="block text-sm font-medium text-neutral-700">
        Return status
        <select value={statusFilter} onChange={event => setStatusFilter(event.target.value)} disabled={updateReturn.isPending || isFetching} className="mt-1 block min-h-11 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm disabled:opacity-50 sm:w-auto">
          <option value="all">All Status</option>
          {['requested', 'approved', 'rejected', 'picked_up', 'refunded', 'closed'].map(status => <option key={status} value={status}>{status.replace('_', ' ').toUpperCase()}</option>)}
        </select>
      </label>
      <div className="space-y-3">
        {!data?.length && <p className="text-neutral-500">No returns found.</p>}
        {data?.map(row => {
          const affected = updateReturn.variables?.id === Number(row.id)
          const failed = affected && !!updateReturn.error
          const pending = affected && updateReturn.isPending
          const disabled = updateReturn.isPending || isFetching || !!updateReturn.error
          return (
            <div key={row.id} aria-busy={pending} className="rounded-xl border border-neutral-200 bg-white p-4">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold">Order #{row.orderId ?? row.orderCode ?? '-'}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusColors[row.status] ?? statusColors.requested}`}>{row.status}</span>
              </div>
              <p className="text-sm text-neutral-600">{row.customerName ?? '-'} · {row.customerPhone ?? '-'}</p>
              <p className="mt-1 text-sm text-neutral-600"><strong>Reason:</strong> {row.reason ?? '-'}</p>
              <p className="text-sm text-neutral-600"><strong>Refund:</strong> UGX {(row.refundAmount ?? 0).toLocaleString()}</p>

              {pending && <p role="status" className="mt-3 text-sm font-semibold text-neutral-700">Saving return status…</p>}
              {failed && (
                <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                  <p>Could not confirm this update. Refresh the return status before trying again.</p>
                  <button onClick={() => void refreshStatus()} disabled={isFetching || updateReturn.isPending} className="mt-2 min-h-11 rounded-lg bg-red-600 px-4 font-semibold text-white disabled:opacity-50">Refresh status</button>
                </div>
              )}
              {affected && updateReturn.isSuccess && <p role="status" className="mt-3 text-sm font-semibold text-emerald-700">Return status saved.</p>}

              <div className="mt-3 flex flex-wrap gap-2">
                {row.status === 'requested' && <>
                  <button onClick={() => { if (window.confirm('Approve return?')) updateReturn.mutate({ key: adminKey, id: Number(row.id), status: 'approved' }) }} disabled={disabled} className="min-h-11 rounded-lg bg-blue-600 px-3 text-sm text-white disabled:opacity-50">Approve</button>
                  <button onClick={() => { if (window.confirm('Reject return?')) updateReturn.mutate({ key: adminKey, id: Number(row.id), status: 'rejected' }) }} disabled={disabled} className="min-h-11 rounded-lg bg-red-600 px-3 text-sm text-white disabled:opacity-50">Reject</button>
                </>}
                {row.status === 'approved' && <button onClick={() => { if (window.confirm('Mark picked up?')) updateReturn.mutate({ key: adminKey, id: Number(row.id), status: 'picked_up' }) }} disabled={disabled} className="min-h-11 rounded-lg bg-sky-600 px-3 text-sm text-white disabled:opacity-50">Mark Picked Up</button>}
                {row.status === 'picked_up' && <button onClick={() => {
                  const reference = window.prompt('Enter the verified manual refund transaction/reference. This records proof; it does not send money.')
                  if (reference?.trim()) updateReturn.mutate({ key: adminKey, id: Number(row.id), status: 'refunded', adminNotes: `Manual refund reference: ${reference.trim()}` })
                }} disabled={disabled} className="min-h-11 rounded-lg bg-emerald-600 px-3 text-sm text-white disabled:opacity-50">Record manual refund</button>}
                {row.status === 'refunded' && <button onClick={() => { if (window.confirm('Close return?')) updateReturn.mutate({ key: adminKey, id: Number(row.id), status: 'closed' }) }} disabled={disabled} className="min-h-11 rounded-lg bg-neutral-600 px-3 text-sm text-white disabled:opacity-50">Close</button>}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
