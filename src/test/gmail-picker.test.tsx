import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { GmailPicker } from '@/components/gmail-picker'
import type { ConnectionsApi } from '@/lib/connections'

const conn = { id: 'c1', provider: 'gmail', account: 'me@x.com', status: 'active' as const, scope: [], lastSync: null, files: 0 }
const rows = [
  { id: 'm1', from: 'Ana <ana@x.com>', subject: 'BOM rev C', date: '2026-12-01T10:00:00Z', snippet: 'attached', attachments: 1 },
  { id: 'm2', from: 'Bo <bo@x.com>', subject: 'Test report', date: '2026-12-02T10:00:00Z', snippet: 'results', attachments: 0 },
]
const api = (over: Partial<ConnectionsApi> = {}) => ({
  list: async () => ({ configured: [], connections: [] }), start: async () => '', chooseFolders: async () => 0, syncAndFetch: async () => [], disconnect: async () => {},
  browse: async () => [{ ref: 'label:INBOX', name: 'Inbox' }], messages: vi.fn(async () => ({ items: rows, next: '' })), ...over,
}) as ConnectionsApi

describe('GmailPicker', () => {
  it('lists emails, searches, and imports the checked ones', async () => {
    const a = api(), onImport = vi.fn(async () => {})
    render(<GmailPicker connection={conn} api={a} onClose={() => {}} onImport={onImport} />)
    await screen.findByText('BOM rev C')
    fireEvent.change(screen.getByLabelText('Search Gmail'), { target: { value: 'from:ana' } })
    await waitFor(() => expect(a.messages).toHaveBeenLastCalledWith('c1', { label: undefined, q: 'from:ana', page: undefined }))
    fireEvent.click(screen.getAllByRole('checkbox')[1]!)
    fireEvent.click(screen.getByRole('button', { name: /Add 1 email/ }))
    await waitFor(() => expect(onImport).toHaveBeenCalledWith([{ ref: 'msg:m1', name: 'BOM rev C', kind: 'gmail-msg' }]))
  })
  it('can leave attachments out', async () => {
    const onImport = vi.fn(async () => {})
    render(<GmailPicker connection={conn} api={api()} onClose={() => {}} onImport={onImport} />)
    await screen.findByText('BOM rev C')
    fireEvent.click(screen.getByLabelText('Include attachments'))
    fireEvent.click(screen.getAllByRole('checkbox')[1]!)
    fireEvent.click(screen.getByRole('button', { name: /Add 1 email/ }))
    await waitFor(() => expect(onImport).toHaveBeenCalledWith([{ ref: 'msg:m1', name: 'BOM rev C', kind: 'gmail-msg-noatt' }]))
  })
  it('shows an empty state and an error with retry', async () => {
    const a = api({ messages: vi.fn(async () => ({ items: [], next: '' })) })
    const { unmount } = render(<GmailPicker connection={conn} api={a} onClose={() => {}} onImport={async () => {}} />)
    await screen.findByText(/No emails match/); unmount()
    render(<GmailPicker connection={conn} api={api({ messages: vi.fn(async () => { throw new Error('boom') }) })} onClose={() => {}} onImport={async () => {}} />)
    await screen.findByRole('alert')
  })
})
