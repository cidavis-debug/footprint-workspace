import { describe, expect, it } from 'vitest'
import { parseHarnessExport } from '@/lib/harness-client'

const row = { type: 'interface', subject: 'CAN bus', attribute: 'bit rate', value: '500', unit: 'kbit/s', status: 'approved', evidence_excerpt: '500 kbit/s', confidence: 1, harness_claim_id: 'h1', page: 3, region: [1, 2, 3, 4], significance: 'high', check_status: 'passed_checks', checks: [], tags: ['can'] }

describe('parseHarnessExport', () => {
  it('keeps valid rows with their evidence columns and source tags', () => {
    const r = parseHarnessExport({ source: { role: 'icd', revision: 'B', status: 'approved', tags: ['comms'] }, claims: [row] })
    expect(r.claims[0]).toMatchObject({ harness_claim_id: 'h1', page: 3, region: [1, 2, 3, 4], check_status: 'passed_checks', affected_systems: [] })
    expect(r.source).toEqual({ role: 'icd', revision: 'B', doc_status: 'approved', tags: ['comms'] })
  })
  it('drops rows that break app constraints instead of repairing them', () => {
    const r = parseHarnessExport({ claims: [row, { ...row, type: 'dimension' }, { ...row, value: '' }] })
    expect(r.claims).toHaveLength(1); expect(r.skippedInvalid).toBe(2)
  })
  it('falls back on unknown status and out-of-range confidence, and rejects a non-export', () => {
    expect(parseHarnessExport({ claims: [{ ...row, status: 'binding', confidence: 7 }] }).claims[0]).toMatchObject({ status: 'unknown', confidence: 0.5 })
    expect(() => parseHarnessExport({ nope: 1 })).toThrow()
  })
})
