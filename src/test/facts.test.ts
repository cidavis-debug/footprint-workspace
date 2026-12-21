import { describe, expect, it } from 'vitest'
import { buildDecisions, buildFacts, factHistory, handledForYou, sinceSummary, suggestTruth } from '@/lib/facts'
import type { EngineeringAlert, EngineeringClaim, EngineeringSource } from '@/lib/engineering-data'
import type { SourceChangeRow } from '@/lib/claim-diff'

const src = (id: string, extra: Partial<EngineeringSource> = {}): EngineeringSource => ({ id, title: `File ${id}`, source_type: 'file', url: null, file_path: null, content_snippet: null, status: 'ready', engineering_analysis_status: 'complete', engineering_summary: null, updated_at: '2026-12-01T00:00:00Z', ...extra })
const claim = (id: string, source_id: string, subject: string, value: string, extra: Partial<EngineeringClaim> = {}): EngineeringClaim => ({ id, source_id, type: 'constraint', subject, attribute: 'voltage', value, unit: 'V', affected_systems: ['Power'], status: 'proposed', evidence_excerpt: 'x', confidence: 0.9, ...extra })
const alert = (id: string, a: string, b: string | null, extra: Partial<EngineeringAlert> = {}): EngineeringAlert => ({ id, new_claim_id: a, related_claim_id: b, severity: 'high', alert_type: 'possible_conflict', title: 'Bus voltage', summary: 's', affected_systems: ['Power'], status: 'open', created_at: '2026-12-10T00:00:00Z', ...extra })

describe('buildFacts', () => {
  it('groups the same fact across files and flags disagreement', () => {
    const f = buildFacts([claim('c1', 's1', 'Main bus', '24'), claim('c2', 's2', 'Main bus', '12'), claim('c3', 's3', 'Mass', '18', { attribute: 'limit' })], [src('s1'), src('s2'), src('s3')], [])
    expect(f).toHaveLength(2)
    expect(f[0]).toMatchObject({ subject: 'Main bus', state: 'disagree' })
    expect(f[0]!.values.map(v => v.text).sort()).toEqual(['12 V', '24 V'])
    expect(f[1]!.state).toBe('single')
  })
  it('joins differently named claims that a conflict ties together', () => {
    const f = buildFacts([claim('c1', 's1', 'Main bus', '24'), claim('c2', 's2', 'Main power bus', '12')], [src('s1'), src('s2')], [alert('a1', 'c2', 'c1')])
    expect(f).toHaveLength(1)
    expect(f[0]!.alerts).toHaveLength(1)
  })
  it('never guesses the current value of a disagreement, only an approved one counts', () => {
    const open = buildFacts([claim('c1', 's1', 'Bus', '24'), claim('c2', 's2', 'Bus', '12')], [src('s1'), src('s2', { updated_at: '2026-12-09T00:00:00Z' })], [])
    expect(open[0]).toMatchObject({ state: 'disagree', current: null })
    const decided = buildFacts([claim('c1', 's1', 'Bus', '24', { status: 'approved' }), claim('c2', 's2', 'Bus', '12')], [src('s1'), src('s2')], [])
    expect(decided[0]!.current).toMatchObject({ text: '24 V' })
  })
  it('says files agree when values match', () => {
    const f = buildFacts([claim('c1', 's1', 'Bus', '24'), claim('c2', 's2', 'Bus', '24.0')], [src('s1'), src('s2')], [])
    expect(f[0]).toMatchObject({ state: 'agreed', current: { text: '24 V' } })
  })
  it('ignores replaced files and decided-against claims', () => {
    const f = buildFacts([claim('c1', 's1', 'Bus', '24'), claim('c2', 's2', 'Bus', '12'), claim('c3', 's3', 'Bus', '5', { status: 'superseded' })], [src('s1'), src('s2', { metadata: { superseded_by: 's1' } as never }), src('s3')], [])
    expect(f).toHaveLength(1)
    expect(f[0]).toMatchObject({ state: 'single', values: [{ text: '24 V' }] })
  })
})

describe('suggestTruth', () => {
  const g = (text: string, claimExtra: Partial<EngineeringClaim>, sExtra: Partial<EngineeringSource> = {}) => { const s = src(text, sExtra); return { key: text, text, sides: [{ claim: claim(text, s.id, 'x', text, claimExtra), source: s, text, version: 1 }] } }
  it('prefers approved, then requirement over notes, then the newest file', () => {
    expect(suggestTruth([g('12 V', {}), g('24 V', { status: 'approved' })])?.text).toBe('24 V')
    expect(suggestTruth([g('12 V', { type: 'assumption' }), g('24 V', { type: 'requirement' })])?.text).toBe('24 V')
    expect(suggestTruth([g('12 V', {}, { updated_at: '2026-12-05T00:00:00Z' }), g('24 V', {}, { updated_at: '2026-11-01T00:00:00Z' })])?.text).toBe('12 V')
  })
  it('declines to guess when nothing separates the values', () => {
    expect(suggestTruth([g('12 V', {}), g('24 V', {})])).toBeNull()
    expect(suggestTruth([])).toBeNull()
  })
})

describe('buildDecisions', () => {
  it('lists open conflicts, most serious first, with a suggestion', () => {
    const claims = [claim('c1', 's1', 'Bus', '24', { type: 'requirement' }), claim('c2', 's2', 'Bus', '12', { type: 'assumption' }), claim('c3', 's1', 'Mass', '18', { attribute: 'm' }), claim('c4', 's2', 'Mass', '20', { attribute: 'm' })]
    const d = buildDecisions([alert('a2', 'c4', 'c3', { severity: 'low' }), alert('a1', 'c2', 'c1'), alert('a3', 'c1', 'c2', { status: 'dismissed' })], claims, [src('s1'), src('s2')])
    expect(d.map(x => x.alert.id)).toEqual(['a1', 'a2'])
    expect(d[0]!.suggested).toMatchObject({ side: 'b' }) // b = the requirement (c1) when a = c2
    expect(d[1]!.suggested).toBeNull()
  })
  it('keeps one-sided alerts (unsupported assumptions)', () => {
    const d = buildDecisions([alert('a1', 'c1', null, { alert_type: 'unsupported_assumption' })], [claim('c1', 's1', 'Runtime', '6', { type: 'assumption' })], [src('s1')])
    expect(d[0]).toMatchObject({ b: null, suggested: null })
  })
})

describe('history and summaries', () => {
  const change = (extra: Partial<SourceChangeRow['diff']> = {}): SourceChangeRow => ({ id: 'x', source_id: 's2', source_title: 'Spec v2', version_from: 1, version_to: 2, created_at: '2026-12-12T00:00:00Z', diff: { added: [], removed: [], unchanged: 0, alerts_raised: [], alerts_cleared: [{ title: 't', severity: 'high' }], changed: [{ before: { type: 'constraint', subject: 'Main bus', attribute: 'voltage', value: '12', unit: 'V', status: 'proposed' }, after: { type: 'constraint', subject: 'Main bus', attribute: 'voltage', value: '24', unit: 'V', status: 'proposed' } }], replaces: 'Spec v1', ...extra } })
  it('lists value changes for a fact', () => {
    expect(factHistory({ subject: 'Main bus', attribute: 'voltage' }, [change()])).toEqual([{ date: '2026-12-12T00:00:00Z', file: 'Spec v2', from: '12 V', to: '24 V', fromVersion: 1, toVersion: 2 }])
    expect(factHistory({ subject: 'Mass', attribute: 'voltage' }, [change()])).toEqual([])
  })
  it('summarises what happened since a time', () => {
    const s = sinceSummary(Date.parse('2026-12-11T00:00:00Z'), [alert('a1', 'c1', null)], [change()], [src('s2', { updated_at: '2026-12-12T00:00:00Z' })])
    expect(s).toEqual({ newConflicts: 0, cleared: 1, filesChanged: 1, linked: 1, any: true })
    expect(sinceSummary(Date.parse('2027-01-01T00:00:00Z'), [alert('a1', 'c1', null)], [change()], []).any).toBe(false)
  })
  it('marks which links can still be undone', () => {
    const h = handledForYou([change()], [src('s2', { metadata: { supersedes: 's1' } as never })])
    expect(h[0]!.undoable).toBe(true)
    expect(handledForYou([change()], [src('s2')])[0]!.undoable).toBe(false)
  })
})
