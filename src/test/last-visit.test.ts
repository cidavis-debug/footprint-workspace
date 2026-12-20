import { describe, expect, it } from 'vitest'
import { touchVisit } from '@/lib/last-visit'

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } }
describe('touchVisit', () => {
  it('knows nothing on the first visit, then the previous one after a gap', () => {
    const s = mem(), t0 = Date.parse('2026-12-01T10:00:00Z'), hour = 3600_000
    expect(touchVisit('w', t0, s)).toBeNull()
    expect(touchVisit('w', t0 + 5 * 60_000, s)).toBeNull() // a refresh is the same visit
    expect(touchVisit('w', t0 + 2 * hour, s)).toBe(t0 + 5 * 60_000)
    expect(touchVisit('w', t0 + 2 * hour + 60_000, s)).toBe(t0 + 5 * 60_000)
  })
  it('keeps workspaces apart and survives no storage', () => {
    const s = mem()
    touchVisit('a', 1, s)
    expect(touchVisit('b', 2, s)).toBeNull()
    expect(touchVisit('a', 1, null)).toBeNull()
  })
})
