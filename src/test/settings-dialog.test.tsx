import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'

const disconnect = vi.fn(async () => {})
const list = vi.fn(async () => ({ configured: ['google'], connections: [{ id: 'c1', provider: 'gmail', account: 'me@x.com', status: 'active', scope: [], lastSync: null, files: 2 }] }))
vi.mock('@/lib/connections-api', () => ({ supabaseConnections: () => ({ list, disconnect }) }))
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getUser: async () => ({ data: { user: { user_metadata: {} } } }), updateUser: async () => ({ error: null }) } } }))

import { SettingsDialog } from '@/components/settings-dialog'
import { readSettings } from '@/lib/settings'

const ws = [{ id: 'w1', name: 'Atlas', parent_id: null }, { id: 'w2', name: 'Propulsion', parent_id: null }]
const open = (tab?: 'apps') => render(<SettingsDialog userId="u1" email="me@x.com" workspaces={ws} workspaceId="w1" onClose={() => {}} {...(tab ? { initialTab: tab } : {})} />)

describe('SettingsDialog', () => {
  beforeEach(() => { localStorage.clear(); disconnect.mockClear() })
  it('saves the display name and default workspace as they change', () => {
    open()
    fireEvent.change(screen.getByLabelText(/Name shown to you/), { target: { value: 'Alex' } })
    expect(readSettings('u1').displayName).toBe('Alex')
    fireEvent.click(screen.getByRole('tab', { name: 'Workspace and chat' }))
    fireEvent.change(screen.getByLabelText(/Open this workspace/), { target: { value: 'w2' } })
    expect(readSettings('u1').defaultWorkspace).toBe('w2')
  })
  it('asks before disconnecting an app', async () => {
    open('apps')
    fireEvent.click(await screen.findByRole('button', { name: /Disconnect Gmail/ }))
    expect(disconnect).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Yes, disconnect' }))
    await waitFor(() => expect(disconnect).toHaveBeenCalledWith('c1'))
  })
})
