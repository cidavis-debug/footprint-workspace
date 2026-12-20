/** Remembers when someone last looked at a workspace, so "since your last visit" survives page refreshes within a session. */
const KEY = (workspaceId: string) => `fp-visit:${workspaceId}`
const SESSION_GAP = 30 * 60 * 1000

/** Returns the time of the previous visit (null on the first one) and records this one. A refresh within 30 minutes is the same visit. */
export function touchVisit(workspaceId: string, now = Date.now(), store: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): number | null {
  if (!store || !workspaceId) return null
  let rec: { at: number; prev: number | null } | null = null
  try { rec = JSON.parse(store.getItem(KEY(workspaceId)) ?? 'null') } catch { rec = null }
  if (!rec || typeof rec.at !== 'number') { try { store.setItem(KEY(workspaceId), JSON.stringify({ at: now, prev: null })) } catch { /* ignore */ } return null }
  const prev = now - rec.at > SESSION_GAP ? rec.at : rec.prev
  try { store.setItem(KEY(workspaceId), JSON.stringify({ at: now, prev })) } catch { /* ignore */ }
  return prev
}
