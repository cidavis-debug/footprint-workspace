import { describe, expect, it } from 'vitest'
import { buildDigest, isDue } from '../../supabase/functions/_shared/digest'

const alert = (id: string, severity: string, created_at: string, status = 'open') => ({ id, title: `Conflict ${id}`, severity, status, created_at, workspace: 'Rover' })
describe('buildDigest', () => {
  it('stays silent when nothing is new', () => {
    expect(buildDigest({ since: '2026-12-10T00:00:00Z', appUrl: 'https://x.test', alerts: [alert('a', 'high', '2026-12-01T00:00:00Z')], changes: [] }).empty).toBe(true)
  })
  it('lists new conflicts by severity and links to Needs attention', () => {
    const d = buildDigest({ since: '2026-12-10T00:00:00Z', appUrl: 'https://x.test/', alerts: [alert('a', 'low', '2026-12-11T00:00:00Z'), alert('b', 'high', '2026-12-12T00:00:00Z'), alert('c', 'high', '2026-12-01T00:00:00Z', 'resolved')], changes: [{ source_title: 'Spec v2', created_at: '2026-12-11T00:00:00Z', replaces: 'Spec v1', workspace: 'Rover' }] })
    expect(d.empty).toBe(false)
    expect(d.subject).toBe('2 new conflicts in your design files')
    expect(d.text.indexOf('HIGH')).toBeLessThan(d.text.indexOf('LOW'))
    expect(d.text).toContain('Spec v2, replaces Spec v1')
    expect(d.text).toContain('https://x.test/radar')
  })
  it('escapes titles in the HTML', () => {
    expect(buildDigest({ since: '2026-01-01T00:00:00Z', appUrl: 'https://x.test', alerts: [{ ...alert('a', 'high', '2026-12-11T00:00:00Z'), title: '<b>x</b>' }], changes: [] }).html).toContain('&lt;b&gt;x&lt;/b&gt;')
  })
})
describe('isDue', () => {
  const now = new Date('2026-12-20T08:00:00Z')
  it('respects the chosen rhythm', () => {
    expect(isDue('off', undefined, now)).toBe(false)
    expect(isDue(undefined, undefined, now)).toBe(false)
    expect(isDue('daily', '2026-12-19T07:00:00Z', now)).toBe(true)
    expect(isDue('daily', '2026-12-20T01:00:00Z', now)).toBe(false)
    expect(isDue('weekly', '2026-12-15T08:00:00Z', now)).toBe(false)
    expect(isDue('weekly', '2026-12-12T08:00:00Z', now)).toBe(true)
  })
})
