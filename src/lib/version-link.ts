/** Pure helpers that recognise "this file is a newer version of that file" from names (and, when available, text). No network, no database. */

export type RevisionTokens = { base: string; version: number[] | null; rev: string | null; date: string | null }

const NOISE = new Set(['final', 'draft', 'copy', 'latest', 'updated', 'revised', 'new', 'old', 'signed'])

/** Splits a file name into its "what is it" part and its "which revision" markers (v1.2, rev C, 2026-12-01). */
export function parseRevision(title: string): RevisionTokens {
  let s = title.toLowerCase().trim().replace(/\.[a-z][a-z0-9]{1,4}$/, '')
  let version: number[] | null = null, rev: string | null = null, date: string | null = null
  s = s.replace(/\b(20\d{2})[-_. ]?(0[1-9]|1[0-2])[-_. ]?(0[1-9]|[12]\d|3[01])\b/, (_m, y: string, mo: string, d: string) => { date = `${y}${mo}${d}`; return ' ' })
  s = s.replace(/(?:^|[\s_\-.(])v(?:ersion)?[\s_-]?(\d+(?:[._]\d+){0,3})(?=$|[\s_\-.)])/, (_m, v: string) => { version = v.split(/[._]/).map(Number); return ' ' })
  s = s.replace(/(?:^|[\s_\-.(])rev(?:ision)?[\s_.-]?([a-z]|\d+)(?=$|[\s_\-.)])/, (_m, r: string) => { rev = r; return ' ' })
  s = s.replace(/\(\d+\)\s*$/, ' ')
  const words = s.split(/[^a-z0-9]+/).filter(w => w && !NOISE.has(w))
  return { base: words.join(' '), version, rev, date }
}

const revRank = (r: string) => /^\d+$/.test(r) ? Number(r) : r.charCodeAt(0) - 96

/** 1 when `a` is clearly newer than `b`, -1 when older, 0 when equal, null when the names give no way to tell. */
export function compareRevisions(a: RevisionTokens, b: RevisionTokens): 1 | -1 | 0 | null {
  if (a.version && b.version) {
    for (let i = 0; i < Math.max(a.version.length, b.version.length); i++) {
      const x = a.version[i] ?? 0, y = b.version[i] ?? 0
      if (x !== y) return x > y ? 1 : -1
    }
    return 0
  }
  if (a.rev && b.rev) return revRank(a.rev) === revRank(b.rev) ? 0 : revRank(a.rev) > revRank(b.rev) ? 1 : -1
  if (a.date && b.date) return a.date === b.date ? 0 : a.date > b.date ? 1 : -1
  return null
}

const words = (s: string) => new Set(s.split(' ').filter(w => w.length > 1))
export function nameSimilarity(a: string, b: string): number {
  const x = words(a), y = words(b)
  if (!x.size || !y.size) return 0
  let shared = 0
  for (const w of x) if (y.has(w)) shared++
  return shared / (x.size + y.size - shared)
}

/** Overlap of 5-word phrases between two texts, 0 to 1 (Jaccard). Only the first 20,000 characters are read. */
export function textSimilarity(a: string, b: string): number {
  const grams = (t: string) => {
    const w = t.toLowerCase().slice(0, 20000).split(/[^a-z0-9.]+/).filter(Boolean)
    const out = new Set<string>()
    for (let i = 0; i + 5 <= w.length; i++) out.add(w.slice(i, i + 5).join(' '))
    return out
  }
  const x = grams(a), y = grams(b)
  if (!x.size || !y.size) return 0
  let shared = 0
  for (const g of x) if (y.has(g)) shared++
  return shared / (x.size + y.size - shared)
}

/** What is stored in `sources.metadata` about a revision link. */
export type RevisionMeta = { version: number; supersedes: string | null; supersededBy: string | null; replacesTitle: string | null }
export function readRevisionMeta(metadata: unknown): RevisionMeta {
  const m = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata as Record<string, unknown> : {}
  const str = (k: string) => typeof m[k] === 'string' && m[k] ? m[k] as string : null
  return { version: typeof m['version'] === 'number' && m['version'] >= 1 ? m['version'] : 1, supersedes: str('supersedes'), supersededBy: str('superseded_by'), replacesTitle: str('replaces_title') }
}
export const isSuperseded = (metadata: unknown) => !!readRevisionMeta(metadata).supersededBy

export type Candidate = { id: string; title: string; metadata?: unknown }
export type RevisionGuess =
  | { kind: 'none' }
  | { kind: 'sure' | 'maybe'; target: Candidate; /** True when the uploaded file is the newer one. */ newer: boolean; reason: string }

const label = (t: RevisionTokens) => t.version ? `v${t.version.join('.')}` : t.rev ? `rev ${t.rev.toUpperCase()}` : t.date ? `${t.date.slice(0, 4)}-${t.date.slice(4, 6)}-${t.date.slice(6)}` : ''

/** Ids worth loading text for: names that are at least loosely alike. */
export function revisionCandidates(title: string, existing: Candidate[]): string[] {
  const t = parseRevision(title)
  return existing
    .filter(c => !isSuperseded(c.metadata) && c.title !== title)
    .map(c => ({ id: c.id, s: nameSimilarity(t.base, parseRevision(c.title).base) }))
    .filter(c => c.s >= 0.34).sort((a, b) => b.s - a.s).slice(0, 3).map(c => c.id)
}

/**
 * Decides whether an uploaded file is another revision of one already in the workspace.
 * "sure" = same document name and a provably higher revision: safe to link without asking.
 * "maybe" = alike but not provable: ask once. Files already replaced by a newer one are never candidates.
 */
export function detectRevision(title: string, existing: Candidate[], newText = '', texts: Map<string, string> = new Map()): RevisionGuess {
  const n = parseRevision(title)
  if (n.base.length < 3) return { kind: 'none' }
  let best: { c: Candidate; order: 1 | -1 | 0 | null; exact: boolean; name: number; text: number; version: number } | null = null
  for (const c of existing) {
    if (c.title === title || isSuperseded(c.metadata)) continue
    const o = parseRevision(c.title)
    const exact = o.base === n.base, name = exact ? 1 : nameSimilarity(n.base, o.base)
    const t = texts.get(c.id)
    const text = t && newText ? textSimilarity(newText, t) : 0
    if (!exact && name < 0.6 && text < 0.6) continue
    const cand = { c, order: compareRevisions(n, o), exact, name, text, version: readRevisionMeta(c.metadata).version }
    // Prefer the exact-name match, then the one whose revision is the highest (the current one), then the most similar text.
    const score = (x: typeof cand) => (x.exact ? 4 : 0) + x.name + x.text + x.version / 1000
    if (!best || score(cand) > score(best)) best = cand
  }
  if (!best) return { kind: 'none' }
  const o = parseRevision(best.c.title)
  const pair = `${label(n) || 'this file'} vs ${label(o) || 'the other'}`
  if (best.order === 1 && (best.exact || best.text >= 0.5)) return { kind: 'sure', target: best.c, newer: true, reason: `Same document name, newer revision (${pair}).` }
  if (best.order === -1) return { kind: 'maybe', target: best.c, newer: false, reason: `Same document, but the name says this one is older (${pair}).` }
  if (best.order === 0 && best.exact && best.text >= 0.5) return { kind: 'none' } // same revision label and near-identical text: a re-export; the same-name path handles true duplicates
  return { kind: 'maybe', target: best.c, newer: true, reason: best.exact ? 'Same document name, but the name does not say which revision is newer.' : best.text >= 0.6 ? 'The text is mostly the same as the other file.' : 'The names are alike.' }
}
