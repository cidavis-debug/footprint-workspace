/** Pure helpers for the Radar "Sources and currency" register and the "Over time" panel. Derived only from data Radar already loads. */
import type { EngineeringAlert, EngineeringClaim, EngineeringSource } from './engineering-data'
import { staleSourceHint } from './claim-confidence'
import { readRevisionMeta } from './version-link'

export type RegisterRow = {
  id: string; title: string; version: number; updatedAt: string | null
  openConflicts: number; likelyOutOfDate: number
  /** Title of the newer file that replaced this one, when it has been replaced. */
  replacedBy: string | null
}
type ChangeLite = { source_id: string | null; version_to: number }

const metaVersion = (s: EngineeringSource): number => {
  const m = s.metadata && typeof s.metadata === 'object' && !Array.isArray(s.metadata) ? s.metadata as Record<string, unknown> : {}
  const v = m['analysis_version'] ?? m['version']
  return typeof v === 'number' ? v : 1
}

/** One row per source. "Open conflicts" counts open alerts that cite it; "likely out of date" counts those where the existing hint names it as the older side. */
export function buildSourceRegister(sources: EngineeringSource[], claims: EngineeringClaim[], alerts: EngineeringAlert[], changes: ChangeLite[]): RegisterRow[] {
  const claimById = new Map(claims.map(c => [c.id, c]))
  const titleById = new Map(sources.map(s => [s.id, s.title]))
  const rows = new Map<string, RegisterRow>(sources.map(s => {
    const fromChanges = Math.max(0, ...changes.filter(c => c.source_id === s.id).map(c => c.version_to))
    return [s.id, { id: s.id, title: s.title, version: Math.max(metaVersion(s), fromChanges, 1), updatedAt: s.updated_at ?? null, openConflicts: 0, likelyOutOfDate: 0, replacedBy: titleById.get(readRevisionMeta(s.metadata).supersededBy ?? '') ?? null }]
  }))
  for (const a of alerts) {
    if (a.status !== 'open') continue
    const pair = [claimById.get(a.new_claim_id), a.related_claim_id ? claimById.get(a.related_claim_id) : undefined].filter((c): c is EngineeringClaim => !!c)
    for (const id of new Set(pair.map(c => c.source_id))) { const r = rows.get(id); if (r) r.openConflicts++ }
    if (pair.length === 2) {
      const hint = staleSourceHint(pair[0], pair[1], sources)
      if (hint.kind === 'stale') { const r = rows.get(hint.sourceId); if (r) r.likelyOutOfDate++ }
    }
  }
  return [...rows.values()].sort((a, b) => b.likelyOutOfDate - a.likelyOutOfDate || b.openConflicts - a.openConflicts || a.title.localeCompare(b.title))
}

export type TrendDay = { day: string; open: number; resolved: number; dismissed: number; total: number }
export type Trend = { days: TrendDay[]; open: number; resolved: number; dismissed: number; total: number; revisions: number }

const localDay = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** Alerts grouped by the day they were raised, split by their current status ("reviewed" counts as open: still needs a decision), plus a count of recorded source revisions. */
export function buildTrend(alerts: EngineeringAlert[], changes: { created_at: string }[]): Trend {
  const byDay = new Map<string, TrendDay>()
  const t: Trend = { days: [], open: 0, resolved: 0, dismissed: 0, total: 0, revisions: changes.length }
  for (const a of alerts) {
    const day = localDay(a.created_at); if (!day) continue
    const d = byDay.get(day) ?? { day, open: 0, resolved: 0, dismissed: 0, total: 0 }
    const k = a.status === 'resolved' ? 'resolved' : a.status === 'dismissed' ? 'dismissed' : 'open'
    d[k]++; d.total++; t[k]++; t.total++
    byDay.set(day, d)
  }
  t.days = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day))
  return t
}
