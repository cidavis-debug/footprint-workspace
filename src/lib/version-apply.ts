/** Database steps for linking a file to its newer revision, and undoing it. Everything is stored in existing columns (no schema change). */
import type { supabase as appClient } from '@/integrations/supabase/client'
import { diffClaims, diffSummary, type DiffClaim, type AlertRef } from './claim-diff'
import { readRevisionMeta } from './version-link'

type Db = typeof appClient
type Meta = Record<string, unknown>
const asMeta = (m: unknown): Meta => m && typeof m === 'object' && !Array.isArray(m) ? { ...(m as Meta) } : {}
const chunk = <T,>(a: T[], n = 150) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))
const ACTIVE = ['open', 'reviewed']

type AlertRow = { id: string; title: string; severity: string }

async function activeAlertsFor(db: Db, claimIds: string[]): Promise<AlertRow[]> {
  const found = new Map<string, AlertRow>()
  for (const ids of chunk(claimIds)) {
    for (const col of ['new_claim_id', 'related_claim_id'] as const) {
      const { data } = await db.from('engineering_alerts').select('id, title, severity').in(col, ids).in('status', ACTIVE)
      for (const a of data ?? []) found.set(a.id, a)
    }
  }
  return [...found.values()]
}
const setAlerts = async (db: Db, ids: string[], status: string) => { for (const part of chunk(ids)) await db.from('engineering_alerts').update({ status }).in('id', part) }

export type LinkResult = { closed: AlertRef[]; claims: number }

/** Marks `oldId` as replaced by `newId`: its facts stop counting, conflicts that only involved them close, and both files remember the link. */
export async function linkRevision(db: Db, o: { oldId: string; newId: string; oldTitle: string; newTitle?: string }): Promise<LinkResult> {
  const [{ data: oldRow }, { data: newRow }, { data: claims }] = await Promise.all([
    db.from('sources').select('metadata').eq('id', o.oldId).maybeSingle(),
    db.from('sources').select('metadata').eq('id', o.newId).maybeSingle(),
    db.from('engineering_claims').select('id, status').eq('source_id', o.oldId),
  ])
  if (!oldRow || !newRow) throw new Error('One of the files is no longer available.')
  const before: Record<string, string> = {}
  for (const c of claims ?? []) if (c.status !== 'superseded') before[c.id] = c.status
  const alerts = await activeAlertsFor(db, (claims ?? []).map(c => c.id))
  const oldMeta = asMeta(oldRow.metadata), newMeta = asMeta(newRow.metadata)
  const oldVersion = readRevisionMeta(oldMeta).version

  // Facts first (they carry the conflicts), then the links, so a failure never leaves a half-linked pair that looks finished.
  if (claims?.length) { const { error } = await db.from('engineering_claims').update({ status: 'superseded' }).eq('source_id', o.oldId); if (error) throw new Error(error.message) }
  if (alerts.length) await setAlerts(db, alerts.map(a => a.id), 'resolved')
  const stamp = new Date().toISOString()
  const e1 = await db.from('sources').update({ metadata: { ...oldMeta, superseded_by: o.newId, superseded_at: stamp, link_undo: { claims: before, alerts: alerts.map(a => a.id) } } as never }).eq('id', o.oldId)
  if (e1.error) throw new Error(e1.error.message)
  const e2 = await db.from('sources').update({ metadata: { ...newMeta, supersedes: o.oldId, replaces_title: o.oldTitle, version: oldVersion + 1, link_undo_version: readRevisionMeta(newMeta).version } as never }).eq('id', o.newId)
  if (e2.error) throw new Error(e2.error.message)
  return { closed: alerts.map(a => ({ title: a.title, severity: a.severity })), claims: claims?.length ?? 0 }
}

/** After the newer file has been read: saves a "what changed" entry comparing its facts with the older file's. Returns the one-line summary. */
export async function recordRevision(db: Db, o: { workspaceId: string; oldId: string; newId: string; oldTitle: string; newTitle: string; closed: AlertRef[] }): Promise<string> {
  const cols = 'id, type, subject, attribute, value, unit, status'
  const [{ data: oldSrc }, { data: newSrc }, { data: oldClaims }, { data: newClaims }] = await Promise.all([
    db.from('sources').select('metadata').eq('id', o.oldId).maybeSingle(),
    db.from('sources').select('metadata').eq('id', o.newId).maybeSingle(),
    db.from('engineering_claims').select(cols).eq('source_id', o.oldId),
    db.from('engineering_claims').select(cols).eq('source_id', o.newId),
  ])
  const undo = asMeta(oldSrc?.metadata)['link_undo'] as { claims?: Record<string, string> } | undefined
  // The older file's facts are marked superseded now; compare them as they were.
  const before = (oldClaims ?? []).map(c => ({ ...c, status: undo?.claims?.[c.id] ?? c.status })) as DiffClaim[]
  const after = (newClaims ?? []) as DiffClaim[]
  const raised: AlertRef[] = []
  for (const ids of chunk((newClaims ?? []).map(c => c.id))) {
    const { data } = await db.from('engineering_alerts').select('title, severity').in('new_claim_id', ids).eq('status', 'open')
    for (const a of data ?? []) raised.push({ title: a.title, severity: a.severity })
  }
  const diff = { ...diffClaims(before, after), alerts_raised: raised, alerts_cleared: o.closed, replaces: o.oldTitle }
  const from = readRevisionMeta(oldSrc?.metadata).version, to = readRevisionMeta(newSrc?.metadata).version
  const { error } = await db.from('source_changes').insert({ workspace_id: o.workspaceId, source_id: o.newId, source_title: o.newTitle, version_from: from, version_to: to, diff: diff as never })
  if (error) console.error('Saving the version history failed (is the source_changes migration applied?)', error.message)
  const summary = diffSummary({ ...diff })
  return `${summary}. ${raised.length} new conflict${raised.length === 1 ? '' : 's'}, ${o.closed.length} cleared.`
}

/** Reverses linkRevision: the older file counts again and the conflicts it had are reopened. Returns the ids so the caller can re-check the newer file. */
export async function undoRevision(db: Db, newId: string): Promise<{ oldId: string } | null> {
  const { data: newRow } = await db.from('sources').select('metadata').eq('id', newId).maybeSingle()
  const newMeta = asMeta(newRow?.metadata)
  const oldId = readRevisionMeta(newMeta).supersedes
  if (!oldId) return null
  const { data: oldRow } = await db.from('sources').select('metadata').eq('id', oldId).maybeSingle()
  const oldMeta = asMeta(oldRow?.metadata)
  const undo = (oldMeta['link_undo'] ?? {}) as { claims?: Record<string, string>; alerts?: string[] }
  const byStatus = new Map<string, string[]>()
  for (const [id, status] of Object.entries(undo.claims ?? {})) byStatus.set(status, [...(byStatus.get(status) ?? []), id])
  for (const [status, ids] of byStatus) for (const part of chunk(ids)) await db.from('engineering_claims').update({ status }).in('id', part)
  if (undo.alerts?.length) await setAlerts(db, undo.alerts, 'open')
  const fromVersion = readRevisionMeta(oldMeta).version
  delete oldMeta['superseded_by']; delete oldMeta['superseded_at']; delete oldMeta['link_undo']
  const before = typeof newMeta['link_undo_version'] === 'number' ? newMeta['link_undo_version'] : 1
  delete newMeta['supersedes']; delete newMeta['replaces_title']; delete newMeta['link_undo_version']
  await db.from('sources').update({ metadata: oldMeta as never }).eq('id', oldId)
  await db.from('sources').update({ metadata: { ...newMeta, version: before } as never }).eq('id', newId)
  await db.from('source_changes').delete().eq('source_id', newId).eq('version_from', fromVersion)
  return { oldId }
}

/** Re-reading a replaced file recreates its facts as current ones; put them back to superseded and close any conflicts they raised. */
export async function keepSuperseded(db: Db, sourceId: string): Promise<void> {
  const { data: row } = await db.from('sources').select('metadata').eq('id', sourceId).maybeSingle()
  if (!readRevisionMeta(row?.metadata).supersededBy) return
  const { data: claims } = await db.from('engineering_claims').select('id').eq('source_id', sourceId).neq('status', 'superseded')
  if (!claims?.length) return
  await db.from('engineering_claims').update({ status: 'superseded' }).eq('source_id', sourceId)
  const alerts = await activeAlertsFor(db, claims.map(c => c.id))
  if (alerts.length) await setAlerts(db, alerts.map(a => a.id), 'resolved')
}
