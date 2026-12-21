/** Pure model behind "Needs attention" and "Current design": one design fact (e.g. Main bus voltage), its value in each current file, and what needs a decision. */
import type { EngineeringAlert, EngineeringClaim, EngineeringSource } from './engineering-data'
import { severityRank } from './engineering-data'
import type { SourceChangeRow } from './claim-diff'
import { isSuperseded, readRevisionMeta } from './version-link'

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim()
/** Same value written two ways (24, 24.0, 24 V) compares equal. */
const valueKey = (c: { value: string; unit: string | null }) => norm(`${c.value} ${c.unit ?? ''}`).replace(/\d+(?:\.\d+)?/g, n => String(Number(n))).replace(/\s/g, '')
export const claimText = (c: { value: string; unit: string | null }) => `${c.value}${c.unit ? ` ${c.unit}` : ''}`
const ACTIVE_ALERT = (a: EngineeringAlert) => a.status === 'open' || a.status === 'reviewed'

export type Side = { claim: EngineeringClaim; source: EngineeringSource | undefined; text: string; version: number; location?: string | null }
export type ValueGroup = { key: string; text: string; sides: Side[] }
export type Truth = { text: string; side: Side; reason: string }
export type FactState = 'disagree' | 'agreed' | 'single'
export type Fact = {
  id: string; subject: string; attribute: string; type: string; areas: string[]
  values: ValueGroup[]; state: FactState; approved: boolean
  current: Truth | null; alerts: EngineeringAlert[]
}

const typeRank = (t: string) => t === 'decision' || t === 'requirement' ? 3 : t === 'constraint' || t === 'interface' ? 2 : t === 'assumption' ? 0 : 1
const statusRank = (s: string) => s === 'approved' ? 3 : s === 'preferred' ? 2 : s === 'superseded' ? 0 : 1
const time = (s: EngineeringSource | undefined) => { const t = Date.parse(s?.updated_at ?? ''); return Number.isNaN(t) ? 0 : t }

/** The most trustworthy value, with the reason in one line. Null when nothing separates the candidates (a person must choose). */
export function suggestTruth(values: ValueGroup[]): Truth | null {
  if (values.length === 0) return null
  const scored = values.map(v => {
    const best = [...v.sides].sort((a, b) => statusRank(b.claim.status) - statusRank(a.claim.status) || typeRank(b.claim.type) - typeRank(a.claim.type) || time(b.source) - time(a.source))[0]!
    return { v, best, s: [statusRank(best.claim.status), typeRank(best.claim.type), time(best.source)] }
  }).sort((x, y) => y.s[0]! - x.s[0]! || y.s[1]! - x.s[1]! || y.s[2]! - x.s[2]!)
  const [top, next] = scored
  if (!top) return null
  const name = top.best.source?.title ?? 'the file'
  if (!next) return { text: top.v.text, side: top.best, reason: `Only found in ${name}.` }
  if (top.s[0] !== next.s[0]) return { text: top.v.text, side: top.best, reason: `${name} is ${top.best.claim.status}; the other is ${next.best.claim.status}.` }
  if (top.s[1] !== next.s[1]) return { text: top.v.text, side: top.best, reason: `A ${top.best.claim.type} outranks a ${next.best.claim.type}.` }
  if (top.s[2] !== next.s[2] && top.s[2]! > 0) return { text: top.v.text, side: top.best, reason: `${name} is the newest file. Update time is only a rough guide.` }
  return null
}

/** Active claims only: replaced files and decided-against claims do not count. */
export const activeClaims = (claims: EngineeringClaim[], sources: EngineeringSource[]) => {
  const dead = new Set(sources.filter(s => isSuperseded(s.metadata)).map(s => s.id))
  return claims.filter(c => c.status !== 'superseded' && !dead.has(c.source_id))
}

export function buildFacts(claims: EngineeringClaim[], sources: EngineeringSource[], alerts: EngineeringAlert[], locations: Record<string, string> = {}): Fact[] {
  const live = activeClaims(claims, sources)
  const byId = new Map(live.map(c => [c.id, c]))
  const srcById = new Map(sources.map(s => [s.id, s]))
  const parent = new Map<string, string>()
  const find = (x: string): string => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r }
  for (const c of live) parent.set(c.id, c.id)
  const byName = new Map<string, string>()
  for (const c of live) { const k = `${norm(c.subject)}|${norm(c.attribute)}`; const first = byName.get(k); if (first) parent.set(find(c.id), find(first)); else byName.set(k, c.id) }
  // A conflict the checker raised says the two claims describe the same thing, even when they are named differently.
  for (const a of alerts) if (ACTIVE_ALERT(a) && a.related_claim_id && byId.has(a.new_claim_id) && byId.has(a.related_claim_id)) parent.set(find(a.new_claim_id), find(a.related_claim_id))

  const groups = new Map<string, EngineeringClaim[]>()
  for (const c of live) groups.set(find(c.id), [...(groups.get(find(c.id)) ?? []), c])
  const facts: Fact[] = []
  for (const [id, cs] of groups) {
    const sides: Side[] = cs.map(claim => { const source = srcById.get(claim.source_id); return { claim, source, text: claimText(claim), version: readRevisionMeta(source?.metadata).version, location: locations[claim.id] ?? null } })
    const vmap = new Map<string, ValueGroup>()
    for (const s of sides) { const k = valueKey(s.claim); const g = vmap.get(k) ?? { key: k, text: s.text, sides: [] }; g.sides.push(s); vmap.set(k, g) }
    const values = [...vmap.values()]
    const files = new Set(sides.map(s => s.claim.source_id))
    const lead = [...cs].sort((a, b) => typeRank(b.type) - typeRank(a.type))[0]!
    const ids = new Set(cs.map(c => c.id))
    const state: FactState = values.length > 1 ? 'disagree' : files.size > 1 ? 'agreed' : 'single'
    const current = values.length === 1
      ? { text: values[0]!.text, side: values[0]!.sides[0]!, reason: state === 'agreed' ? `${files.size} files agree.` : `Only found in ${values[0]!.sides[0]!.source?.title ?? 'one file'}.` }
      // A disagreement is never settled by a guess: only a value someone approved counts as current.
      : (() => { const ok = values.filter(v => v.sides.some(x => x.claim.status === 'approved')); const t = ok.length === 1 ? ok[0]! : null; const side = t?.sides.find(x => x.claim.status === 'approved'); return t && side ? { text: t.text, side, reason: `${side.source?.title ?? 'A file'} is approved.` } : null })()
    facts.push({
      id, subject: lead.subject, attribute: lead.attribute, type: lead.type,
      areas: [...new Set(cs.flatMap(c => c.affected_systems ?? []))], values, state,
      approved: cs.some(c => c.status === 'approved'), current,
      alerts: alerts.filter(a => ACTIVE_ALERT(a) && (ids.has(a.new_claim_id) || (a.related_claim_id && ids.has(a.related_claim_id)))),
    })
  }
  // Disagreements first, then single-source facts last: the list reads as "what to look at" to "what is settled".
  const order = (f: Fact) => f.state === 'disagree' ? 0 : f.state === 'agreed' ? 1 : 2
  return facts.sort((a, b) => order(a) - order(b) || a.subject.localeCompare(b.subject) || a.attribute.localeCompare(b.attribute))
}

export type HistoryEntry = { date: string; file: string; from: string; to: string; fromVersion: number; toVersion: number }
/** Value changes recorded for this fact when a newer file replaced an older one. */
export function factHistory(fact: Pick<Fact, 'subject' | 'attribute'>, changes: SourceChangeRow[]): HistoryEntry[] {
  const key = `${norm(fact.subject)}|${norm(fact.attribute)}`
  return changes.flatMap(c => c.diff.changed
    .filter(x => `${norm(x.after.subject)}|${norm(x.after.attribute)}` === key || `${norm(x.before.subject)}|${norm(x.before.attribute)}` === key)
    .map(x => ({ date: c.created_at, file: c.source_title, from: claimText(x.before), to: claimText(x.after), fromVersion: c.version_from, toVersion: c.version_to })))
    .sort((a, b) => b.date.localeCompare(a.date))
}

export type Decision = {
  alert: EngineeringAlert; areas: string[]
  a: Side; b: Side | null
  /** Which side Footprint would pick, and why. Null when nothing separates them. */
  suggested: { side: 'a' | 'b'; reason: string } | null
}

/** Conflicts waiting for a person, most serious first. */
export function buildDecisions(alerts: EngineeringAlert[], claims: EngineeringClaim[], sources: EngineeringSource[], locations: Record<string, string> = {}): Decision[] {
  const byId = new Map(claims.map(c => [c.id, c]))
  const srcById = new Map(sources.map(s => [s.id, s]))
  const side = (c: EngineeringClaim): Side => { const source = srcById.get(c.source_id); return { claim: c, source, text: claimText(c), version: readRevisionMeta(source?.metadata).version, location: locations[c.id] ?? null } }
  const out: Decision[] = []
  for (const alert of alerts.filter(ACTIVE_ALERT)) {
    const ca = byId.get(alert.new_claim_id); if (!ca) continue
    const cb = alert.related_claim_id ? byId.get(alert.related_claim_id) : undefined
    const a = side(ca), b = cb ? side(cb) : null
    let suggested: Decision['suggested'] = null
    if (b && valueKey(ca) !== valueKey(cb!)) {
      const t = suggestTruth([{ key: 'a', text: a.text, sides: [a] }, { key: 'b', text: b.text, sides: [b] }])
      if (t) suggested = { side: t.side === a ? 'a' : 'b', reason: t.reason }
    }
    out.push({ alert, areas: alert.affected_systems ?? [], a, b, suggested })
  }
  return out.sort((x, y) => severityRank(x.alert.severity) - severityRank(y.alert.severity) || Number(y.alert.status === 'open') - Number(x.alert.status === 'open') || y.alert.created_at.localeCompare(x.alert.created_at))
}

export type SinceSummary = { newConflicts: number; cleared: number; filesChanged: number; linked: number; any: boolean }
/** What happened since the user last looked. Everything is derived from timestamps already loaded. */
export function sinceSummary(since: number, alerts: EngineeringAlert[], changes: SourceChangeRow[], sources: EngineeringSource[]): SinceSummary {
  const after = (iso: string | null | undefined) => { const t = Date.parse(iso ?? ''); return !Number.isNaN(t) && t > since }
  const recent = changes.filter(c => after(c.created_at))
  const s = {
    newConflicts: alerts.filter(a => ACTIVE_ALERT(a) && after(a.created_at)).length,
    cleared: recent.reduce((n, c) => n + c.diff.alerts_cleared.length, 0),
    filesChanged: Math.max(recent.length, sources.filter(x => after(x.updated_at) && !isSuperseded(x.metadata)).length),
    linked: recent.filter(c => c.diff.replaces).length,
  }
  return { ...s, any: s.newConflicts + s.cleared + s.filesChanged + s.linked > 0 }
}

/** Files that were linked to an older version, newest first: the "handled for you" list. */
export const handledForYou = (changes: SourceChangeRow[], sources: EngineeringSource[]) => {
  const live = new Map(sources.map(s => [s.id, s]))
  return changes.filter(c => c.diff.replaces).slice(0, 5).map(c => ({ change: c, undoable: !!c.source_id && !!readRevisionMeta(live.get(c.source_id)?.metadata).supersedes }))
}
