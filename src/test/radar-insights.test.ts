import { describe, expect, it } from 'vitest'
import { buildSourceRegister, buildTrend } from '@/lib/radar-insights'
import type { EngineeringAlert, EngineeringClaim, EngineeringSource } from '@/lib/engineering-data'

const src = (id: string, extra: Partial<EngineeringSource> = {}): EngineeringSource => ({ id, title: `Doc ${id}`, source_type: 'file', url: null, file_path: null, content_snippet: null, status: 'ready', engineering_analysis_status: 'complete', engineering_summary: null, updated_at: '2026-12-01T00:00:00Z', ...extra })
const claim = (id: string, source_id: string, status = 'proposed'): EngineeringClaim => ({ id, source_id, type: 'constraint', subject: 's', attribute: 'a', value: '1', unit: null, affected_systems: [], status, evidence_excerpt: 'x', confidence: 0.9 })
const alert = (id: string, a: string, b: string | null, status = 'open', created_at = '2026-12-02T12:00:00'): EngineeringAlert => ({ id, new_claim_id: a, related_claim_id: b, severity: 'high', alert_type: 'x', title: 't', summary: 's', affected_systems: [], status, created_at })

describe('buildSourceRegister', () => {
  it('counts open conflicts per source and flags the older side', () => {
    const sources = [src('s1', { updated_at: '2026-11-01T00:00:00Z' }), src('s2'), src('s3')]
    const claims = [claim('c1', 's1'), claim('c2', 's2'), claim('c3', 's2'), claim('c4', 's3')]
    const rows = buildSourceRegister(sources, claims, [alert('a1', 'c2', 'c1'), alert('a2', 'c3', 'c4', 'resolved')], [])
    const by = Object.fromEntries(rows.map(r => [r.id, r]))
    expect(by['s1'].openConflicts).toBe(1)
    expect(by['s1'].likelyOutOfDate).toBe(1)
    expect(by['s2'].openConflicts).toBe(1)
    expect(by['s2'].likelyOutOfDate).toBe(0)
    expect(by['s3'].openConflicts).toBe(0)
    expect(rows[0].id).toBe('s1')
  })
  it('names the newer file that replaced a source', () => {
    const rows = buildSourceRegister([src('s1', { metadata: { superseded_by: 's2' } as never }), src('s2')], [], [], [])
    expect(Object.fromEntries(rows.map(r => [r.id, r.replacedBy]))).toEqual({ s1: 'Doc s2', s2: null })
  })
  it('takes the version from recorded changes or metadata, default 1', () => {
    const rows = buildSourceRegister([src('s1'), src('s2', { metadata: { analysis_version: 3 } as never }), src('s3')], [], [], [{ source_id: 's1', version_to: 2 }])
    expect(Object.fromEntries(rows.map(r => [r.id, r.version]))).toEqual({ s1: 2, s2: 3, s3: 1 })
  })
})

describe('buildTrend', () => {
  it('groups by day raised and by current status', () => {
    const t = buildTrend([alert('1', 'a', null, 'open', '2026-12-02T10:00:00'), alert('2', 'a', null, 'resolved', '2026-12-02T11:00:00'), alert('3', 'a', null, 'dismissed', '2026-12-03T11:00:00'), alert('4', 'a', null, 'reviewed', '2026-12-03T12:00:00')], [{ created_at: '2026-12-03T00:00:00' }])
    expect(t.total).toBe(4); expect(t.open).toBe(2); expect(t.resolved).toBe(1); expect(t.dismissed).toBe(1); expect(t.revisions).toBe(1)
    expect(t.days.map(d => d.total)).toEqual([2, 2])
  })
  it('is empty-safe', () => { expect(buildTrend([], []).days).toEqual([]) })
})
