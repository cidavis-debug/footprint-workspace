import { describe, expect, it } from 'vitest'
import { applyDecision, decisionLine, reopenDecision, splitSummary, undoDecision } from '@/lib/decide'
import type { Decision } from '@/lib/facts'

type Row = Record<string, unknown>
function fakeDb(seed: Record<string, Row[]>) {
  const t: Record<string, Row[]> = JSON.parse(JSON.stringify(seed))
  const from = (name: string) => {
    const filters: ((r: Row) => boolean)[] = []
    let op: 'select' | 'update' = 'select', patch: Row = {}
    const run = () => { const rows = (t[name] ??= []).filter(r => filters.every(f => f(r))); if (op === 'update') rows.forEach(r => Object.assign(r, patch)); return { data: op === 'select' ? rows.map(r => ({ ...r })) : null, error: null } }
    const q: Record<string, unknown> = {
      select: () => q, eq: (k: string, v: unknown) => (filters.push(r => r[k] === v), q), neq: (k: string, v: unknown) => (filters.push(r => r[k] !== v), q),
      in: (k: string, v: unknown[]) => (filters.push(r => v.includes(r[k])), q), update: (p: Row) => (op = 'update', patch = p, q),
      then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
    }
    return q
  }
  return { db: { from } as never, t }
}
const side = (id: string, text: string, status = 'proposed', title = id) => ({ claim: { id, status } as never, source: { title } as never, text, version: 1 })
const decision = (): Decision => ({ alert: { id: 'a1', status: 'open', summary: 'Bus differs.' } as never, areas: [], a: side('c1', '24 V', 'proposed', 'Requirements'), b: side('c2', '12 V', 'proposed', 'Design Review'), suggested: null })
const seed = () => ({
  engineering_claims: [{ id: 'c1', status: 'proposed' }, { id: 'c2', status: 'proposed' }],
  engineering_alerts: [{ id: 'a1', status: 'open', summary: 'Bus differs.', new_claim_id: 'c1', related_claim_id: 'c2' }, { id: 'a2', status: 'open', summary: 'Other.', new_claim_id: 'c2', related_claim_id: 'c9' }, { id: 'a3', status: 'open', summary: 'Unrelated', new_claim_id: 'c8', related_claim_id: null }],
})

describe('decisions', () => {
  it('words the record in one line', () => {
    expect(decisionLine(decision(), 'a', ' spec governs ', '2026-12-20')).toBe('Decision (2026-12-20): Use 24 V (Requirements). Reason: spec governs')
    expect(decisionLine(decision(), 'both', '', '2026-12-20')).toBe('Decision (2026-12-20): Both values are fine.')
  })
  it('approves the chosen value, retires the other, closes the conflict and what only it caused', async () => {
    const { db, t } = fakeDb(seed())
    await applyDecision(db, decision(), 'a', 'spec governs')
    expect(t['engineering_claims']!.map(c => c['status'])).toEqual(['approved', 'superseded'])
    expect(t['engineering_alerts']!.map(a => a['status'])).toEqual(['resolved', 'resolved', 'open'])
    expect(String(t['engineering_alerts']![0]!['summary'])).toContain('Reason: spec governs')
  })
  it('"both are fine" dismisses and leaves values alone', async () => {
    const { db, t } = fakeDb(seed())
    await applyDecision(db, decision(), 'both')
    expect(t['engineering_claims']!.map(c => c['status'])).toEqual(['proposed', 'proposed'])
    expect(t['engineering_alerts']![0]!['status']).toBe('dismissed')
  })
  it('undo puts everything back', async () => {
    const { db, t } = fakeDb(seed())
    const token = await applyDecision(db, decision(), 'b', 'x')
    expect(t['engineering_claims']!.map(c => c['status'])).toEqual(['superseded', 'approved'])
    await undoDecision(db, token)
    expect(t['engineering_claims']!.map(c => c['status'])).toEqual(['proposed', 'proposed'])
    expect(t['engineering_alerts']!.map(a => a['status'])).toEqual(['open', 'open', 'open'])
    expect(t['engineering_alerts']![0]!['summary']).toBe('Bus differs.')
  })
  it('refuses to choose on a one-sided alert', async () => {
    const { db } = fakeDb(seed())
    await expect(applyDecision(db, { ...decision(), b: null }, 'b')).rejects.toThrow()
  })
  it('keeps the decision readable and reopens it later', async () => {
    const { db, t } = fakeDb(seed())
    await applyDecision(db, decision(), 'a', 'spec governs')
    const saved = String(t['engineering_alerts']![0]!['summary'])
    const parts = splitSummary(saved)
    expect(parts.text).toBe('Bus differs.')
    expect(parts.decision).toContain('Use 24 V')
    expect(parts.decision).not.toContain('undo')
    await reopenDecision(db, { id: 'a1', summary: saved })
    expect(t['engineering_claims']!.map(c => c['status'])).toEqual(['proposed', 'proposed'])
    expect(t['engineering_alerts']![0]).toMatchObject({ status: 'open', summary: 'Bus differs.' })
  })
  it('reopens a decision that has no saved undo data', async () => {
    const { db, t } = fakeDb(seed())
    await reopenDecision(db, { id: 'a1', summary: 'Bus differs.\n\nDecision (2026-01-01): Both values are fine.' })
    expect(t['engineering_alerts']![0]).toMatchObject({ status: 'open', summary: 'Bus differs.' })
  })
})
