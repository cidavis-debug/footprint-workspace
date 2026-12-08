/**
 * Workspace sharing: thin wrappers over the database functions in supabase/migrations/*_workspace_sharing.sql.
 * The database is the authority; anything here only decides what the screen offers.
 * Before that SQL is applied the functions do not exist, and the app behaves as a single-person workspace.
 */
import { useEffect, useState } from 'react'
import { supabase } from '@/integrations/supabase/client'
import type { WsNode } from '@/lib/workspace-tree'

export type Role = 'owner' | 'editor' | 'viewer'
export type MemberRole = Exclude<Role, 'owner'>
export type Access = Map<string, { role: Role; shared: boolean }>
export type Person = { user_id: string; email: string | null; full_name: string | null; role: Role; granted_on: string; granted_on_name: string }
export type Invitation = { id: string; email: string; role: MemberRole; expires_at: string }
export type Preview = { workspace_name: string | null; role: MemberRole | null; reason: string | null }

export const ROLE_LABEL: Record<Role, string> = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' }
export const INVITE_DAYS = 7

export const inviteUrl = (origin: string, token: string) => `${origin}/join/${token}`
export const isToken = (value: string) => /^[0-9a-f]{64}$/.test(value)

type Reply = { data: unknown; error: { message: string } | null }
/** The generated database types do not list these functions, so the client is called untyped here. */
async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const client = supabase as unknown as { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<Reply> }
  const { data, error } = await client.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data as T
}

/** My role on every workspace I can see, or null when sharing is not available (SQL not applied, or the request failed). */
export async function loadAccess(): Promise<Access | null> {
  try {
    const rows = await rpc<{ workspace_id: string; role: Role; shared_with_me: boolean }[] | null>('my_workspace_access')
    return Array.isArray(rows) ? new Map(rows.map(r => [r.workspace_id, { role: r.role, shared: r.shared_with_me }])) : null
  } catch { return null }
}

export const listPeople = async (workspaceId: string) => (await rpc<Person[] | null>('list_workspace_people', { _workspace_id: workspaceId })) ?? []
export const listInvitations = async (workspaceId: string) => (await rpc<Invitation[] | null>('list_workspace_invitations', { _workspace_id: workspaceId })) ?? []
export const invitePerson = (workspaceId: string, email: string, role: MemberRole) => rpc<string>('invite_to_workspace', { _workspace_id: workspaceId, _email: email, _role: role })
export const cancelInvitation = (id: string) => rpc<void>('cancel_invitation', { _invitation_id: id })
export const previewInvitation = async (token: string) => (await rpc<Preview[] | null>('preview_invitation', { _token: token }))?.[0] ?? null
export const acceptInvitation = (token: string) => rpc<string>('accept_invitation', { _token: token })
export const setMemberRole = (workspaceId: string, userId: string, role: MemberRole) => rpc<void>('set_member_role', { _workspace_id: workspaceId, _user_id: userId, _role: role })
export const removeMember = (workspaceId: string, userId: string) => rpc<void>('remove_member', { _workspace_id: workspaceId, _user_id: userId })

/** Adds my role and "shared with me" to each workspace, for the sidebar. Unknown ones are left as they are. */
export const withAccess = <T extends WsNode>(list: T[], access: Access | null): T[] =>
  access ? list.map(w => { const a = access.get(w.id); return a ? { ...w, role: a.role, shared: a.shared } : w }) : list

/**
 * Loads access for a signed-in (not demo) user, again whenever the set of workspaces changes.
 * `ready` is false until the first answer, so automatic writes can wait for it.
 */
export function useWorkspaceAccess(userId: string | null, workspaceIds: string[]) {
  const [state, setState] = useState<{ access: Access | null; ready: boolean }>({ access: null, ready: false })
  const key = workspaceIds.join(',')
  useEffect(() => {
    if (!userId) { setState({ access: null, ready: true }); return }
    if (!key) return
    let cancelled = false
    void loadAccess().then(access => { if (!cancelled) setState({ access, ready: true }) })
    return () => { cancelled = true }
  }, [userId, key])
  return state
}
