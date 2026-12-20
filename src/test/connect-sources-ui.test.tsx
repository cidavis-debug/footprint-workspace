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
    fireEvent.change(screen.getByLabelText('Ingest output file'), { target: { files: [file([{ name: 'icd.pdf', role: 'icd', suggested_folder: 'Atlas/Controls/Interfaces' }])] } })
    await screen.findByText(/2 new folders to create/)
    fireEvent.click(screen.getByRole('button', { name: 'Create suggested folders' }))
    await waitFor(() => expect(screen.getByText('Created 2 folders.')).toBeTruthy())
    expect(createFolder.mock.calls).toEqual([['Controls', 'atlas'], ['Interfaces', 'id-Controls']])
  })
  it('shows an error for a file that is not ingest output', async () => {
    render(<ConnectSources workspaces={ws} rootId={null} createFolder={async () => null} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Ingest output file'), { target: { files: [file({ nope: 1 })] } })
    await screen.findByText(/Expected a list of records/)
  })
})

describe('ConnectSources connections', () => {
  const api = (over: object = {}) => ({
    list: async () => ({ configured: ['gdrive'], connections: [{ id: 'c1', provider: 'gdrive', account: 'a@x.com', status: 'needs_reauth' as const, scope: ['Specs'], lastSync: null, files: 3 }] }),
    startUrl: (p: string) => `/connect/${p}/start`, disconnect: vi.fn(async () => {}), ...over,
  })
  it('shows Connect only for configured providers and lists connected accounts with status', async () => {
    render(<ConnectSources workspaces={ws} rootId={null} createFolder={async () => null} onClose={() => {}} api={api()} />)
    const link = await screen.findByRole('link', { name: 'Connect Google Drive' })
    expect(link.getAttribute('href')).toBe('/connect/gdrive/start')
    expect(screen.getAllByText('Not available yet')).toHaveLength(4)
    expect(screen.getByText('a@x.com')).toBeTruthy(); expect(screen.getAllByText(/Sign in again/).length).toBeGreaterThan(0)
  })
  it('disconnects after confirmation', async () => {
    const a = api(); vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<ConnectSources workspaces={ws} rootId={null} createFolder={async () => null} onClose={() => {}} api={a} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(a.disconnect).toHaveBeenCalledWith('c1'))
  })
})
