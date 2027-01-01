// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { notifyManager, onlineManager, QueryClient, QueryClientProvider, useMutation, useQuery, type UseMutationOptions } from '@tanstack/react-query'

type ReturnUpdate = { key: string; id: number; status: string; adminNotes?: string }
const server = vi.hoisted(() => ({ list: vi.fn(), update: vi.fn() }))
vi.mock('../../providers/trpc', () => ({
  trpc: {
    admin: {
      returns: {
        useQuery: (input: unknown, options: { enabled: boolean }) => useQuery({ queryKey: ['returns', input], queryFn: () => server.list(), retry: false, ...options }),
      },
      updateReturnStatus: {
        useMutation: (options: UseMutationOptions<unknown, Error, ReturnUpdate>) => useMutation({ mutationFn: (input: ReturnUpdate) => server.update(input), ...options }),
      },
    },
  },
}))
import ReturnsPanel from './ReturnsPanel'

let root: Root
let container: HTMLDivElement
let client: QueryClient
let rows: { id: number; orderId: number; status: string; reason: string; refundAmount: number }[]

const button = (label: string) => {
  const match = Array.from(container.querySelectorAll('button')).find(item => item.textContent?.trim() === label)
  if (!match) throw new Error(`Button not found: ${label}`)
  return match
}
const click = async (label: string) => { await act(async () => button(label).click()) }
const eventually = async (check: () => void) => {
  await vi.waitFor(async () => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    check()
  })
}
const render = async () => {
  await act(async () => root.render(<QueryClientProvider client={client}><ReturnsPanel adminKey="synthetic-admin-key" /></QueryClientProvider>))
}

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  notifyManager.setScheduler(callback => callback())
  onlineManager.setOnline(true)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  rows = [{ id: 11, orderId: 101, status: 'requested', reason: 'Synthetic test return', refundAmount: 1000 }]
  server.list.mockImplementation(async () => structuredClone(rows))
  server.update.mockImplementation(async (input: ReturnUpdate) => {
    rows = rows.map(row => row.id === input.id ? { ...row, status: input.status } : row)
    return { ok: true }
  })
  vi.stubGlobal('confirm', vi.fn(() => true))
  vi.stubGlobal('prompt', vi.fn(() => null))
})

afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  container.remove()
  onlineManager.setOnline(true)
  notifyManager.setScheduler(callback => setTimeout(callback, 0))
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('administrator return status feedback', () => {
  it('shows a safe failure and requires a fresh server read before another attempt', async () => {
    rows.push({ id: 12, orderId: 102, status: 'requested', reason: 'Second synthetic return', refundAmount: 0 })
    server.update.mockRejectedValueOnce(new Error('SQL secret synthetic-admin-key customer-private-value'))
    await render()
    await click('Approve')
    await eventually(() => expect(container.querySelector('[role="alert"]')?.textContent).toContain('Could not confirm this update'))
    expect(container.textContent).not.toContain('SQL secret')
    expect(container.textContent).not.toContain('synthetic-admin-key')
    expect(container.textContent).not.toContain('customer-private-value')
    expect(button('Approve').disabled).toBe(true)
    expect(button('Reject').disabled).toBe(true)
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1)
    expect(Array.from(container.querySelectorAll('button')).filter(item => ['Approve', 'Reject'].includes(item.textContent?.trim() ?? '')).every(item => item.disabled)).toBe(true)
    expect(rows[0].status).toBe('requested')
    await click('Refresh status')
    await eventually(() => expect(button('Approve').disabled).toBe(false))
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(server.update).toHaveBeenCalledTimes(1)
    await click('Approve')
    await eventually(() => expect(container.textContent).toContain('Return status saved.'))
    expect(server.update).toHaveBeenCalledTimes(2)
    expect(button('Mark Picked Up')).toBeTruthy()
  })

  it('refreshes a committed update after a lost response without replaying it', async () => {
    server.update.mockImplementationOnce(async () => { rows[0].status = 'approved'; throw new Error('Lost response') })
    await render()
    await click('Approve')
    await eventually(() => expect(button('Approve').disabled).toBe(true))
    await click('Refresh status')
    await eventually(() => expect(button('Mark Picked Up').disabled).toBe(false))
    expect(container.textContent).not.toContain('Could not confirm')
    expect(server.update).toHaveBeenCalledTimes(1)
  })

  it('does not unlock writes when the refresh also fails', async () => {
    server.update.mockRejectedValueOnce(new Error('Synthetic write failure'))
    await render()
    await click('Reject')
    await eventually(() => expect(container.textContent).toContain('Could not confirm'))
    server.list.mockRejectedValueOnce(new Error('Synthetic read failure'))
    await click('Refresh status')
    await eventually(() => expect(container.textContent).toContain('Could not load returns'))
    expect(container.textContent).not.toContain('No returns found')
    expect(container.querySelectorAll('button')).toHaveLength(1)
    await click('Refresh returns')
    await eventually(() => expect(button('Approve').disabled).toBe(false))
    expect(server.update).toHaveBeenCalledTimes(1)
  })

  it('announces saving and prevents duplicate clicks while a write is pending', async () => {
    let finish!: (value: unknown) => void
    server.update.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await render()
    await click('Approve')
    await eventually(() => expect(container.querySelector('[aria-busy="true"]')).not.toBeNull())
    expect(container.textContent).toContain('Saving return status')
    expect(button('Approve').disabled).toBe(true)
    expect(button('Reject').disabled).toBe(true)
    expect(container.querySelector('select')?.disabled).toBe(true)
    await click('Approve')
    expect(server.update).toHaveBeenCalledTimes(1)
    await act(async () => { rows[0].status = 'approved'; finish({ ok: true }) })
    await eventually(() => expect(container.textContent).toContain('Return status saved.'))
  })

  it('fails an offline write visibly and never queues a retry on reconnect', async () => {
    await render()
    onlineManager.setOnline(false)
    server.update.mockRejectedValueOnce(new Error('Synthetic offline transport'))
    await click('Approve')
    await eventually(() => expect(container.textContent).toContain('Could not confirm'))
    await act(async () => { onlineManager.setOnline(true) })
    await eventually(() => expect(server.update).toHaveBeenCalledTimes(1))
    expect(button('Approve').disabled).toBe(true)
  })

  it('keeps manual refund recording explicit and requires a reference', async () => {
    rows[0].status = 'picked_up'
    await render()
    await click('Record manual refund')
    expect(server.update).not.toHaveBeenCalled()
    expect(window.prompt).toHaveBeenCalledWith(expect.stringContaining('does not send money'))
    vi.mocked(window.prompt).mockReturnValueOnce('   ')
    await click('Record manual refund')
    expect(server.update).not.toHaveBeenCalled()
    vi.mocked(window.prompt).mockReturnValueOnce('STAGING-REFERENCE')
    await click('Record manual refund')
    await eventually(() => expect(container.textContent).toContain('Return status saved.'))
    expect(server.update).toHaveBeenCalledExactlyOnceWith({ key: 'synthetic-admin-key', id: 11, status: 'refunded', adminNotes: 'Manual refund reference: STAGING-REFERENCE' })
    expect(container.textContent).not.toContain('money sent')
  })

  it('does not send a cancelled confirmation', async () => {
    await render()
    vi.mocked(window.confirm).mockReturnValueOnce(false)
    await click('Reject')
    expect(server.update).not.toHaveBeenCalled()
  })

  it('shows a failed list request instead of an empty queue or raw details', async () => {
    server.list.mockRejectedValueOnce(new Error('SQL internal parameters'))
    await render()
    await eventually(() => expect(container.textContent).toContain('Could not load returns'))
    expect(container.textContent).not.toContain('No returns found')
    expect(container.textContent).not.toContain('SQL internal')
  })
})
