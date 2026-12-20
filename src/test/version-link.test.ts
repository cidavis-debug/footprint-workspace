import { describe, expect, it } from 'vitest'
import { compareRevisions, detectRevision, isSuperseded, nameSimilarity, parseRevision, readRevisionMeta, revisionCandidates, textSimilarity } from '@/lib/version-link'

const c = (id: string, title: string, metadata: unknown = {}) => ({ id, title, metadata })

describe('parseRevision', () => {
  it('separates the document name from its revision', () => {
    expect(parseRevision('Atlas-Rover-Requirements-v1.2.pdf')).toMatchObject({ base: 'atlas rover requirements', version: [1, 2] })
    expect(parseRevision('Atlas Rover Requirements v2_0 FINAL.docx')).toMatchObject({ base: 'atlas rover requirements', version: [2, 0] })
    expect(parseRevision('Thermal memo rev C.docx')).toMatchObject({ base: 'thermal memo', rev: 'c' })
    expect(parseRevision('BOM 2026-12-03.xlsx')).toMatchObject({ base: 'bom', date: '20261203' })
    expect(parseRevision('notes (2).txt').base).toBe('notes')
  })
  it('does not treat ordinary words as versions', () => {
    expect(parseRevision('Valve-specs.pdf')).toMatchObject({ base: 'valve specs', version: null })
    expect(parseRevision('Review-notes.docx')).toMatchObject({ base: 'review notes', rev: null })
  })
})

describe('compareRevisions', () => {
  it('orders versions, revision letters and dates', () => {
    expect(compareRevisions(parseRevision('a v2.0'), parseRevision('a v1.2'))).toBe(1)
    expect(compareRevisions(parseRevision('a v1.10'), parseRevision('a v1.9'))).toBe(1)
    expect(compareRevisions(parseRevision('a v1'), parseRevision('a v1.0'))).toBe(0)
    expect(compareRevisions(parseRevision('a rev B'), parseRevision('a rev C'))).toBe(-1)
    expect(compareRevisions(parseRevision('a 2026-12-05'), parseRevision('a 2026-12-01'))).toBe(1)
    expect(compareRevisions(parseRevision('a'), parseRevision('a v1'))).toBeNull()
  })
})

describe('similarity', () => {
  it('scores names and text', () => {
    expect(nameSimilarity('atlas rover requirements', 'atlas rover requirements')).toBe(1)
    expect(nameSimilarity('atlas rover requirements', 'battery test plan')).toBe(0)
    const a = 'The main power bus shall operate at 24 V nominal and the controllers talk over CAN at 500 kbit/s in all modes.'
    expect(textSimilarity(a, a)).toBe(1)
    expect(textSimilarity(a, 'Completely unrelated text about thermal paste and heat sinks for the enclosure design today.')).toBe(0)
  })
})

describe('detectRevision', () => {
  const old = c('1', 'Atlas-Rover-Requirements-v1.2.pdf')
  const others = [c('2', 'Atlas-BOM-v0.4.xlsx'), c('3', 'Atlas-Battery-Test-Plan.docx')]

  it('links a clearly newer revision without asking', () => {
    const g = detectRevision('Atlas-Rover-Requirements-v2.0.pdf', [old, ...others])
    expect(g).toMatchObject({ kind: 'sure', newer: true, target: { id: '1' } })
  })
  it('picks the current revision when several exist', () => {
    const g = detectRevision('Atlas-Rover-Requirements-v3.0.pdf', [old, c('4', 'Atlas-Rover-Requirements-v2.0.pdf', { version: 2 }), ...others])
    expect(g).toMatchObject({ kind: 'sure', target: { id: '4' } })
  })
  it('ignores files that were already replaced', () => {
    const replaced = c('1', old.title, { superseded_by: '9' })
    expect(detectRevision('Atlas-Rover-Requirements-v2.0.pdf', [replaced])).toEqual({ kind: 'none' })
  })
  it('asks when the upload looks older', () => {
    expect(detectRevision('Atlas-Rover-Requirements-v1.0.pdf', [old])).toMatchObject({ kind: 'maybe', newer: false })
  })
  it('asks when the name gives no order', () => {
    expect(detectRevision('Atlas-Rover-Requirements.pdf', [old])).toMatchObject({ kind: 'maybe', newer: true })
  })
  it('does not link different documents', () => {
    expect(detectRevision('Atlas-Thermal-Analysis-Memo.docx', [old, ...others])).toEqual({ kind: 'none' })
    expect(detectRevision('BOM.xlsx', [old])).toEqual({ kind: 'none' })
  })
  it('asks about a renamed file whose text is nearly the same', () => {
    const text = 'The main power bus shall operate at 24 V nominal. Controllers shall communicate over CAN bus at 500 kbit/s. The electronics enclosure shall be rated IP54. Vehicle mass shall not exceed 18 kg in the fully loaded state.'
    const g = detectRevision('Rover spec rewrite.pdf', [c('7', 'Atlas Rover Requirements.pdf')], text, new Map([['7', text + ' Added line.']]))
    expect(g.kind).toBe('maybe')
  })
  it('never links a file to itself', () => {
    expect(detectRevision(old.title, [old])).toEqual({ kind: 'none' })
  })
})

describe('metadata helpers', () => {
  it('reads link fields defensively', () => {
    expect(readRevisionMeta(null)).toEqual({ version: 1, supersedes: null, supersededBy: null, replacesTitle: null })
    expect(readRevisionMeta({ version: 3, supersedes: 'a', replaces_title: 'X' })).toMatchObject({ version: 3, supersedes: 'a', replacesTitle: 'X' })
    expect(isSuperseded({ superseded_by: 'b' })).toBe(true)
    expect(isSuperseded({})).toBe(false)
  })
  it('lists only alike, current files as text candidates', () => {
    expect(revisionCandidates('Atlas-Rover-Requirements-v2.0.pdf', [old1(), c('5', 'Other.pdf')])).toEqual(['1'])
  })
})
function old1() { return c('1', 'Atlas-Rover-Requirements-v1.2.pdf') }
