import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ConnectSources } from '@/components/connect-sources'

const ws = [{ id: 'atlas', name: 'Atlas', parent_id: null }]
const file = (obj: unknown) => new File([JSON.stringify(obj)], 'ingest.json', { type: 'application/json' })
Object.defineProperty(File.prototype, 'text', { value: function (this: Blob) { return new Promise<string>(r => { const f = new FileReader(); f.onload = () => r(String(f.result)); f.readAsText(this) }) }, configurable: true })

describe('ConnectSources', () => {
  it('lists connectors as not available and creates only the missing folders, parents first', async () => {
    const createFolder = vi.fn(async (name: string) => `id-${name}`)
    render(<ConnectSources workspaces={ws} rootId={null} createFolder={createFolder} onClose={() => {}} />)
    expect(screen.getAllByText('Not available yet')).toHaveLength(5)
    fireEvent.change(screen.getByLabelText('Organized files (.json)'), { target: { files: [file([{ name: 'icd.pdf', role: 'icd', suggested_folder: 'Atlas/Controls/Interfaces' }])] } })
    await screen.findByText(/2 new folders to create/)
    fireEvent.click(screen.getByRole('button', { name: 'Create suggested folders' }))
    await waitFor(() => expect(screen.getByText('Created 2 folders.')).toBeTruthy())
    expect(createFolder.mock.calls).toEqual([['Controls', 'atlas'], ['Interfaces', 'id-Controls']])
  })
  it('shows an error for a file that is not ingest output', async () => {
    render(<ConnectSources workspaces={ws} rootId={null} createFolder={async () => null} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Organized files (.json)'), { target: { files: [file({ nope: 1 })] } })
    await screen.findByText(/Expected a list of records/)
  })
})

describe('ConnectSources connections', () => {
  const api = (over: object = {}) => ({
    list: async () => ({ configured: ['google'], connections: [{ id: 'c1', provider: 'google', account: 'a@x.com', status: 'needs_reauth' as const, scope: ['Specs'], lastSync: null, files: 3 }] }),
    start: async (p: string) => `/connect/${p}/start`, chooseFolders: async () => 0, syncAndFetch: async () => [], disconnect: vi.fn(async () => {}), ...over,
  })
  it('shows Connect only for configured providers and lists connected accounts with status', async () => {
    render(<ConnectSources workspaces={ws} rootId={null} createFolder={async () => null} onClose={() => {}} api={api()} />)
    await screen.findByRole('button', { name: 'Connect Google Drive' })
    expect(screen.getAllByText('Not available yet')).toHaveLength(4)
    expect(screen.getByText('a@x.com')).toBeTruthy(); expect(screen.getAllByText(/Sign in again/).length).toBeGreaterThan(0)
  })
  it('disconnects after confirmation', async () => {
    const a = api(); vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<ConnectSources workspaces={ws} rootId={null} createFolder={async () => null} onClose={() => {}} api={a} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(a.disconnect).toHaveBeenCalledWith('c1'))
  })
  it('on return from Google opens the folder picker, then syncs and lists the imported files', async () => {
    const chooseFolders = vi.fn(async () => 1), syncAndFetch = vi.fn(async () => [new File(['x'], 'spec.pdf')]), onImport = vi.fn(async () => {})
    const a = api({ list: async () => ({ configured: ['google'], connections: [{ id: 'c9', provider: 'google', account: 'me@x.com', status: 'active' as const, scope: [], lastSync: null, files: 0 }] }), chooseFolders, syncAndFetch })
    render(<ConnectSources workspaces={ws} rootId={null} createFolder={async () => null} onClose={() => {}} api={a} onImport={onImport} returned={{ connected: 'c9' }} />)
    await waitFor(() => expect(chooseFolders).toHaveBeenCalledWith('c9'))
    await screen.findByText(/Imported 1 file from me@x.com/)
    expect(onImport).toHaveBeenCalled(); expect(screen.getByText('spec.pdf')).toBeTruthy()
  })
  it('explains a failed return in plain words', async () => {
    render(<ConnectSources workspaces={ws} rootId={null} createFolder={async () => null} onClose={() => {}} api={api()} returned={{ failed: 'expired' }} />)
    await screen.findByText(/took too long/)
  })
})
