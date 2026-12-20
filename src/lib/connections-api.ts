import { supabase } from '@/integrations/supabase/client'
import type { Connection, ConnectionsApi, ConnectionStatus } from '@/lib/connections'
import { pickDriveFolders } from '@/lib/drive-picker'

// The connector tables arrive with the connections migration, after the generated types were last built.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

const invoke = async <T,>(fn: string, body: unknown): Promise<T> => {
  const { data, error } = await supabase.functions.invoke(fn, { body: body as Record<string, unknown> })
  if (error) throw new Error('We could not reach the server. Check your connection and try again.')
  const failure = (data as { error?: string } | null)?.error
  if (failure) throw new Error(/\b(429|403)\b|rate|quota/i.test(failure) ? 'Gmail is busy right now. Wait a few seconds and try again.' : /needs_reauth|invalid_grant|token/i.test(failure) ? 'Gmail needs you to sign in again. Close this and click Sign in again.' : 'Something went wrong talking to Gmail. Try again.')
  return data as T
}

/** Providers whose credentials the server holds; set VITE_CONNECTORS (e.g. "google") when a provider is set up. */
const configuredProviders = () => {
  const l = String(import.meta.env['VITE_CONNECTORS'] ?? 'google').split(',').map(s => s.trim()).filter(Boolean)
  return l.includes('google') && !l.includes('gmail') ? [...l, 'gmail'] : l // Gmail uses the same Google client as Drive
}
/** Gmail sign-ins are stored as provider google with this suffix on the account label. */
const GMAIL_TAG = ' · Gmail'

export function supabaseConnections(workspaceId: string): ConnectionsApi {
  const sourcesOf = async (connectionId: string): Promise<{ id: string; name: string; kind: string }[]> => {
    const { data } = await db.from('connection_sources').select('id, name, kind').eq('connection_id', connectionId).eq('enabled', true)
    return data ?? []
  }
  return {
    async list() {
      const { data: conns, error } = await db.from('connections').select('id, provider, account_label, status').order('created_at', { ascending: true })
      if (error) return { configured: configuredProviders(), connections: [] }
      const { data: srcs } = await db.from('connection_sources').select('id, connection_id, name, last_sync_at')
      const { data: files } = await db.from('synced_files').select('source_id').eq('removed', false)
      const byConn = (id: string) => (srcs ?? []).filter((s: { connection_id: string }) => s.connection_id === id)
      const connections: Connection[] = (conns ?? []).map((c: { id: string; provider: string; account_label: string; status: string }) => {
        const mine = byConn(c.id) as { id: string; name: string; last_sync_at: string | null }[]
        const ids = new Set(mine.map(m => m.id))
        const status: ConnectionStatus = c.status === 'needs_reauth' ? 'needs_reauth' : 'active'
        const last = mine.map(m => m.last_sync_at).filter((x): x is string => !!x).sort().pop() ?? null
        const gm = c.provider === 'google' && c.account_label.endsWith(GMAIL_TAG)
        return { id: c.id, provider: gm ? 'gmail' : c.provider, account: (gm ? c.account_label.slice(0, -GMAIL_TAG.length) : c.account_label) || c.provider, status, scope: mine.map(m => m.name).filter(Boolean), lastSync: last, files: (files ?? []).filter((f: { source_id: string }) => ids.has(f.source_id)).length }
      })
      return { configured: configuredProviders(), connections }
    },
    async start(provider) { return (await invoke<{ url: string }>('connect-start', { provider, workspace_id: workspaceId })).url },
    async browse(connectionId) { return invoke<{ ref: string; name: string }[]>('connection-browse', { connection_id: connectionId }) },
    async messages(connectionId, o) { return invoke('connection-browse', { connection_id: connectionId, mode: 'messages', ...o }) },
    async addSources(connectionId, items) {
      if (!items.length) return 0
      const { error } = await db.from('connection_sources').upsert(items.map(p => ({ connection_id: connectionId, ref: p.ref, name: p.name, kind: p.kind ?? 'gmail' })), { onConflict: 'connection_id,ref,kind' })
      if (error) throw new Error(error.message)
      return items.length
    },
    async chooseFolders(connectionId) {
      const { access_token } = await invoke<{ access_token: string }>('connection-token', { connection_id: connectionId })
      const picked = await pickDriveFolders(access_token)
      if (!picked.length) return 0
      const { error } = await db.from('connection_sources').upsert(picked.map(p => ({ connection_id: connectionId, ref: p.id, name: p.name, kind: p.isFolder ? '' : 'file' })), { onConflict: 'connection_id,ref,kind' })
      if (error) throw new Error(error.message)
      return picked.length
    },
    async syncAndFetch(connectionId) {
      const sources = await sourcesOf(connectionId)
      for (const s of sources) {
        for (let more = true, rounds = 0; more && rounds < 20; rounds++) more = !!(await invoke<{ more?: boolean }>('connection-sync', { source_id: s.id })).more
      }
      if (!sources.length) return []
      const { data: files } = await db.from('synced_files').select('name, path, source_id, storage_path').in('source_id', sources.map(s => s.id)).eq('removed', false)
      const out: File[] = []
      for (const f of (files ?? []) as { name: string; path: string; source_id: string; storage_path: string }[]) {
        const { data: blob } = await supabase.storage.from('connector-files').download(f.storage_path)
        if (!blob) continue
        const src = sources.find(s => s.id === f.source_id)
        // A picked folder becomes a workspace of the same name; a single picked file stays in the open workspace.
        const relDir = [src && src.kind === 'gmail-msg' ? 'Gmail' : src && src.kind !== 'file' ? src.name : '', f.path].filter(Boolean).join('/')
        out.push(Object.assign(new File([blob], f.name, { type: blob.type }), { relDir }))
      }
      return out
    },
    async disconnect(id) {
      const sources = await sourcesOf(id)
      if (sources.length) {
        const { data: files } = await db.from('synced_files').select('storage_path').in('source_id', sources.map(s => s.id))
        const paths = ((files ?? []) as { storage_path: string }[]).map(f => f.storage_path)
        if (paths.length) await supabase.storage.from('connector-files').remove(paths)
      }
      const { error } = await db.from('connections').delete().eq('id', id)
      if (error) throw new Error(error.message)
    },
  }
}
