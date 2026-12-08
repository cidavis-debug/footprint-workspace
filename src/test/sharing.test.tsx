import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }))

import { ShareDialog } from '@/components/share-dialog'
import { WorkspaceTree } from '@/components/workspace-tree'
import { inviteUrl, isToken, loadAccess, withAccess } from '@/lib/sharing'

const ok = (data: unknown) => Promise.resolve({ data, error: null })
const people = [
  { user_id: 'o', email: 'olive@x.test', full_name: null, role: 'owner', granted_on: 'ws', granted_on_name: 'Rover' },
  { user_id: 'v', email: 'vera@x.test', full_name: null, role: 'viewer', granted_on: 'ws', granted_on_name: 'Rover' },
]
const answer = (fn: string) => ok(fn === 'list_workspace_people' ? people : fn === 'invite_to_workspace' ? 'a'.repeat(64) : [])
const dialog = (userId: string, role: 'owner' | 'viewer', onLeft = () => {}) =>
  render(<ShareDialog workspaceId="ws" workspaceName="Rover" userId={userId} role={role} onClose={() => {}} onLeft={onLeft} />)

beforeEach(() => { rpc.mockReset(); rpc.mockImplementation(answer); localStorage.clear() })

describe('sharing helpers', () => {
  it('puts the token in the path so the sign-in redirect keeps it', () => {
    expect(inviteUrl('https://x.test', 'abc')).toBe('https://x.test/join/abc')
    expect(isToken('a'.repeat(64))).toBe(true)
    expect(isToken('../login')).toBe(false)
  })
  it('reports sharing as unavailable when the database functions are missing', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Could not find the function' } })
    expect(await loadAccess()).toBeNull()
    const list = [{ id: 'a', name: 'A', parent_id: null }]
    expect(withAccess(list, null)).toBe(list)
  })
})

describe('WorkspaceTree with sharing', () => {
  const ws = [
    { id: 'mine', name: 'Mine', parent_id: null, role: 'owner' as const, shared: false },
    { id: 'theirs', name: 'Theirs', parent_id: null, role: 'viewer' as const, shared: true },
  ]
  it('labels shared workspaces and offers no new sub-workspace to a viewer', () => {
    render(<WorkspaceTree workspaces={ws} value="mine" onChange={() => {}} onCreate={async () => {}} />)
    expect(screen.getByText('Shared with you')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add sub-workspace to Mine' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add sub-workspace to Theirs' })).toBeNull()
  })
  it('shows no label when nothing is shared', () => {
    render(<WorkspaceTree workspaces={[ws[0]!]} value="mine" onChange={() => {}} />)
    expect(screen.queryByText('Shared with you')).toBeNull()
  })
})

describe('ShareDialog', () => {
  it('lets the owner invite and shows a link to copy', async () => {
    dialog('o', 'owner')
    await screen.findByText('2 people have access')
    fireEvent.change(screen.getByLabelText('Email to invite'), { target: { value: 'eddie@x.test' } })
    fireEvent.change(screen.getByLabelText('Role for the invitation'), { target: { value: 'editor' } })
    fireEvent.click(screen.getByRole('button', { name: 'Invite' }))
    const link = await screen.findByLabelText('Invitation link') as HTMLInputElement
    expect(link.value).toContain('/join/' + 'a'.repeat(64))
    expect(rpc).toHaveBeenCalledWith('invite_to_workspace', { _workspace_id: 'ws', _email: 'eddie@x.test', _role: 'editor' })
  })
  it('changes a role', async () => {
    dialog('o', 'owner')
    fireEvent.change(await screen.findByLabelText('Role for vera@x.test'), { target: { value: 'editor' } })
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('set_member_role', { _workspace_id: 'ws', _user_id: 'v', _role: 'editor' }))
  })
  it('gives a viewer no invite or remove controls, only Leave', async () => {
    const onLeft = vi.fn()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    dialog('v', 'viewer', onLeft)
    await screen.findByText('2 people have access')
    expect(screen.queryByLabelText('Email to invite')).toBeNull()
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull()
    expect(rpc).not.toHaveBeenCalledWith('list_workspace_invitations', expect.anything())
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
    await waitFor(() => expect(onLeft).toHaveBeenCalled())
    expect(rpc).toHaveBeenCalledWith('remove_member', { _workspace_id: 'ws', _user_id: 'v' })
  })
  it('shows what the database refused', async () => {
    rpc.mockImplementation((fn: string) => fn === 'invite_to_workspace' ? Promise.resolve({ data: null, error: { message: 'That person already has access.' } }) : answer(fn))
    dialog('o', 'owner')
    fireEvent.change(screen.getByLabelText('Email to invite'), { target: { value: 'vera@x.test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Invite' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('already has access')
  })
})
