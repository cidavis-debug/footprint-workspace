import { describe, expect, it } from 'vitest'
import { alertQuestion, bySeverity, engineeringPrompt, filterAlerts, severityRank, type EngineeringAlert, type EngineeringClaim, type EngineeringSource } from '@/lib/engineering-data'

const claim = (id: string, source_id: string, type: string): EngineeringClaim => ({ id, source_id, type, subject: 'Bus', attribute: 'Voltage', value: '24', unit: 'V', affected_systems: ['Power'], status: 'proposed', evidence_excerpt: 'Bus is 24 V.', confidence: 0.8 })
const alert = (status: string, alert_type = 'possible_conflict'): EngineeringAlert => ({ id: status, new_claim_id: 'new', related_claim_id: 'old', severity: 'high', alert_type, title: 'Possible voltage conflict', summary: '24 V versus 48 V.', affected_systems: ['Power'], status, created_at: '2026-10-12T00:00:00Z' })
const source = (id: string, status = 'ready'): EngineeringSource => ({ id, status, title: id, source_type: 'file', url: null, file_path: null, content_snippet: 'Bus is 24 V.', engineering_analysis_status: 'complete', engineering_summary: null })

describe('Engineering attention feed', () => {
  const claims = [claim('new', 'a', 'constraint'), claim('old', 'b', 'interface')]
  const alerts = [alert('reviewed'), alert('resolved'), alert('dismissed'), alert('open')]
  it('shows open before reviewed and excludes resolved/dismissed from All', () => expect(filterAlerts(alerts, claims, 'All').map(a => a.status)).toEqual(['open', 'reviewed']))
  it('always sorts high, then medium, then low; within a severity open before reviewed, then newest first', () => {
    const mk = (id: string, severity: string, status: string, created_at: string) => ({ ...alert(status), id, severity, created_at })
    const list = [mk('low-new', 'low', 'open', '2026-10-14T00:00:00Z'), mk('high-rev', 'high', 'reviewed', '2026-10-15T00:00:00Z'), mk('med-open', 'medium', 'open', '2026-10-13T00:00:00Z'), mk('high-old', 'high', 'open', '2026-10-11T00:00:00Z'), mk('high-new', 'high', 'open', '2026-10-12T00:00:00Z')]
    expect(filterAlerts(list, claims, 'All').map(a => a.id)).toEqual(['high-new', 'high-old', 'high-rev', 'med-open', 'low-new'])
  })
  it('filters interfaces, constraints, assumptions, and resolved', () => {
    expect(filterAlerts(alerts, claims, 'Interfaces')).toHaveLength(2)
    expect(filterAlerts(alerts, claims, 'Constraints')).toHaveLength(2)
    expect(filterAlerts(alerts, claims, 'Assumptions')).toHaveLength(0)
    expect(filterAlerts([alert('open', 'unsupported_assumption')], claims, 'Assumptions')).toHaveLength(1)
    expect(filterAlerts(alerts, claims, 'Resolved').map(a => a.status)).toEqual(['resolved'])
  })
  it('maps both conflicting sources and preserves approval status', () => {
    const prompt = engineeringPrompt([source('a'), source('b')], claims, alerts, 'Is there a conflict?')
    expect(prompt).toContain('"new_source":"S1"')
    expect(prompt).toContain('"related_source":"S2"')
    expect(prompt).toContain('"status":"proposed"')
    expect(prompt).toContain('Do not resolve conflicts')
    expect(prompt).not.toContain('"status":"resolved"')
  })
  it('excludes claims and alerts whose supporting sources are not in this workspace context', () => {
    const prompt = engineeringPrompt([source('a', 'indexing')], claims, alerts, 'Question')
    expect(prompt).not.toContain('"source_id":"b"')
    expect(prompt).toContain('"open_alerts":[]')
    expect(prompt).toContain('"text":null')
  })
  it('asks for concise Markdown with tag-only citations', () => {
    const prompt = engineeringPrompt([source('a', 'ready')], claims, alerts, 'Question')
    expect(prompt).toContain('FORMAT (the answer field is Markdown)')
    expect(prompt).toContain('Never write a source title')
    expect(prompt).toContain('Confidence (model-estimated): High|Medium|Low')
    expect(prompt).toContain('MUST state both values and both source kinds')
    expect(prompt).toContain('never a bare tag or a title')
    expect(prompt).toContain('EVERY conflicting source/value pair')
    expect(prompt).toContain('MUST be Medium or Low whenever sources conflict')
    expect(prompt).not.toContain('plain headings without markdown')
  })
  it('bySeverity orders high, medium, low without mutating and keeps ties stable', () => {
    const items = [{ id: 'l', severity: 'low' }, { id: 'm1', severity: 'medium' }, { id: 'h', severity: 'high' }, { id: 'm2', severity: 'medium' }, { id: 'x', severity: 'weird' }]
    expect(bySeverity(items).map(i => i.id)).toEqual(['h', 'm1', 'm2', 'l', 'x'])
    expect(items[0].id).toBe('l')
    expect(['low', 'high', 'medium'].sort((a, b) => severityRank(a) - severityRank(b))).toEqual(['high', 'medium', 'low'])
  })
  it('prompt asks for severity-ordered conflicts and lists open alerts high first', () => {
    const prompt = engineeringPrompt([source('a', 'ready'), source('b', 'ready')], claims, [{ ...alert('open'), id: 'lowA', severity: 'low' }, { ...alert('open'), id: 'highA', severity: 'high' }], 'Q')
    expect(prompt).toContain('High first, then Medium, then Low')
    expect(prompt.indexOf('"id":"highA"')).toBeGreaterThan(-1)
    expect(prompt.indexOf('"id":"highA"')).toBeLessThan(prompt.indexOf('"id":"lowA"'))
  })
  it('builds an editable question for Ask about this', () => {
    expect(alertQuestion('Main bus voltage.', ['Requirements', 'Design review'])).toBe('Why do "Requirements" and "Design review" disagree about Main bus voltage? Which one is approved or more recent?')
    expect(alertQuestion('CAN rate')).toBe('Which sources disagree about CAN rate, and what does each one say?')
  })
})
