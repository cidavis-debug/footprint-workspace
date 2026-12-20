import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ConnectSources } from '@/components/connect-sources'


describe('ConnectSources', () => {
  it('lists every connector as not available when nothing is configured', async () => {
    render(<ConnectSources onClose={() => {}} />)
    expect(await screen.findAllByText('Not available yet')).toHaveLength(5)
  })
  it('shows loading, not "not available", until the first answer arrives', () => {
    render(<ConnectSources onClose={() => {}} />)
    expect(screen.queryByText('Not available yet')).toBeNull()
    expect(screen.getAllByText('Loading…').length).toBeGreaterThan(0)
  })
})

describe('ConnectSources connections', () => {
  const api = (over: object = {}) => ({
    list: async () => ({ configured: ['google'], connections: [{ id: 'c1', provider: 'google', account: 'a@x.com', status: 'needs_reauth' as const, scope: ['Specs'], lastSync: null, files: 3 }] }),
    start: async (p: string) => `/connect/${p}/start`, chooseFolders: async () => 0, syncAndFetch: async () => [], disconnect: vi.fn(async () => {}), ...over,
  })
  it('shows Connect only for configured providers and lists connected accounts with status', async () => {
    render(<ConnectSources onClose={() => {}} api={api()} />)
    await screen.findByRole('button', { name: 'Connect Google Drive' })
    expect(screen.getAllByText('Not available yet')).toHaveLength(4)
    expect(screen.getByText('a@x.com')).toBeTruthy(); expect(screen.getAllByText(/Sign in again/).length).toBeGreaterThan(0)
  })
  it('disconnects after confirmation', async () => {
    const a = api(); vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<ConnectSources onClose={() => {}} api={a} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(a.disconnect).toHaveBeenCalledWith('c1'))
  })
  it('on return from Google opens the folder picker, then syncs and lists the imported files', async () => {
    const chooseFolders = vi.fn(async () => 1), syncAndFetch = vi.fn(async () => [new File(['x'], 'spec.pdf')]), onImport = vi.fn(async () => {})
    const a = api({ list: async () => ({ configured: ['google'], connections: [{ id: 'c9', provider: 'google', account: 'me@x.com', status: 'active' as const, scope: [], lastSync: null, files: 0 }] }), chooseFolders, syncAndFetch })
    render(<ConnectSources onClose={() => {}} api={a} onImport={onImport} returned={{ connected: 'c9' }} />)
    await waitFor(() => expect(chooseFolders).toHaveBeenCalledWith('c9'))
    await screen.findByText(/Imported 1 file from me@x.com/)
    expect(onImport).toHaveBeenCalled(); expect(screen.getByText('spec.pdf')).toBeTruthy()
  })
  it('explains a failed return in plain words', async () => {
    render(<ConnectSources onClose={() => {}} api={api()} returned={{ failed: 'expired' }} />)
    await screen.findByText(/took too long/)
  })
})
