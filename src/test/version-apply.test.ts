import { describe, expect, it } from 'vitest'
import { keepSuperseded, linkRevision, recordRevision, undoRevision } from '@/lib/version-apply'

type Row = Record<string, unknown>
/** A tiny in-memory stand-in for the Supabase client: just the calls version-apply makes. */
function fakeDb(seed: Record<string, Row[]>) {
  const t: Record<string, Row[]> = JSON.parse(JSON.stringify(seed))
  const from = (name: string) => {
    const filters: ((r: Row) => boolean)[] = []
    let op: 'select' | 'update' | 'delete' | 'insert' = 'select', patch: Row = {}
    const run = () => {
      const rows = (t[name] ??= []).filter(r => filters.every(f => f(r)))
      if (op === 'update') rows.forEach(r => Object.assign(r, patch))
      if (op === 'delete') t[name] = t[name]!.filter(r => !rows.includes(r))
      return { data: op === 'select' ? rows.map(r => ({ ...r })) : null, error: null }
    }
    const q: Record<string, unknown> = {
      select: () => q, eq: (k: string, v: unknown) => (filters.push(r => r[k] === v), q), neq: (k: string, v: unknown) => (filters.push(r => r[k] !== v), q),
      in: (k: string, v: unknown[]) => (filters.push(r => v.includes(r[k])), q),
      update: (p: Row) => (op = 'update', patch = p, q), delete: () => (op = 'delete', q),
      insert: (p: Row) => { (t[name] ??= []).push({ id: `new${t[name]!.length}`, ...p }); return Promise.resolve({ data: null, error: null }) },
      maybeSingle: () => Promise.resolve({ data: run().data?.[0] ?? null, error: null }),
      then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
    }
    return q
  }
  return { db: { from } as never, t }
}

const seed = () => ({
  sources: [{ id: 'old', metadata: { version: 1 } }, { id: 'new', metadata: { version: 1 } }],
  engineering_claims: [
    { id: 'c1', source_id: 'old', type: 'constraint', subject: 'Main bus', attribute: 'voltage', value: '12', unit: 'V', status: 'proposed' },
    { id: 'c2', source_id: 'old', type: 'constraint', subject: 'Enclosure', attribute: 'rating', value: 'IP54', unit: null, status: 'approved' },
    { id: 'c3', source_id: 'new', type: 'constraint', subject: 'Main bus', attribute: 'voltage', value: '24', unit: 'V', status: 'proposed' },
    { id: 'c4', source_id: 'new', type: 'constraint', subject: 'Enclosure', attribute: 'rating', value: 'IP54', unit: null, status: 'approved' },
  ],
  engineering_alerts: [
    { id: 'a1', title: 'Bus voltage differs', severity: 'high', status: 'open', new_claim_id: 'c1', related_claim_id: 'x' },
    { id: 'a2', title: 'Other', severity: 'low', status: 'dismissed', new_claim_id: 'c2', related_claim_id: null },
    { id: 'a3', title: 'Unrelated', severity: 'low', status: 'open', new_claim_id: 'zz', related_claim_id: null },
  ],
  source_changes: [] as Row[],
})

describe('version links', () => {
  it('replaces the older file: its facts stop counting, its open conflicts close, both files remember', async () => {
    const { db, t } = fakeDb(seed())
    const r = await linkRevision(db, { oldId: 'old', newId: 'new', oldTitle: 'Spec v1' })
    expect(r.closed).toEqual([{ title: 'Bus voltage differs', severity: 'high' }])
    expect(t['engineering_claims']!.filter(c => c['source_id'] === 'old').every(c => c['status'] === 'superseded')).toBe(true)
    expect(t['engineering_claims']!.filter(c => c['source_id'] === 'new').map(c => c['status'])).toEqual(['proposed', 'approved'])
    expect(t['engineering_alerts']!.map(a => a['status'])).toEqual(['resolved', 'dismissed', 'open'])
    expect(t['sources']![0]!['metadata']).toMatchObject({ superseded_by: 'new' })
    expect(t['sources']![1]!['metadata']).toMatchObject({ supersedes: 'old', version: 2, replaces_title: 'Spec v1' })
  })

  it('records what changed using the older file’s original statuses', async () => {
    const { db, t } = fakeDb(seed())
    const link = await linkRevision(db, { oldId: 'old', newId: 'new', oldTitle: 'Spec v1' })
    const line = await recordRevision(db, { workspaceId: 'w', oldId: 'old', newId: 'new', oldTitle: 'Spec v1', newTitle: 'Spec v2', closed: link.closed })
    expect(line).toBe('1 value changed. 0 new conflicts, 1 cleared.')
    const row = t['source_changes']![0]!
    expect(row).toMatchObject({ workspace_id: 'w', source_id: 'new', source_title: 'Spec v2', version_from: 1, version_to: 2 })
    expect((row['diff'] as { replaces: string; unchanged: number }).replaces).toBe('Spec v1')
    expect((row['diff'] as { unchanged: number }).unchanged).toBe(1)
  })

  it('undo restores facts, conflicts and versions', async () => {
    const { db, t } = fakeDb(seed())
    const link = await linkRevision(db, { oldId: 'old', newId: 'new', oldTitle: 'Spec v1' })
    await recordRevision(db, { workspaceId: 'w', oldId: 'old', newId: 'new', oldTitle: 'Spec v1', newTitle: 'Spec v2', closed: link.closed })
    expect(await undoRevision(db, 'new')).toEqual({ oldId: 'old' })
    expect(t['engineering_claims']!.filter(c => c['source_id'] === 'old').map(c => c['status'])).toEqual(['proposed', 'approved'])
    expect(t['engineering_alerts']![0]!['status']).toBe('open')
    expect(t['engineering_alerts']![1]!['status']).toBe('dismissed')
    expect(t['sources']![0]!['metadata']).toEqual({ version: 1 })
    expect(t['sources']![1]!['metadata']).toEqual({ version: 1 })
    expect(t['source_changes']).toHaveLength(0)
    expect(await undoRevision(db, 'new')).toBeNull()
  })

  it('keeps a replaced file replaced after it is read again', async () => {
    const { db, t } = fakeDb(seed())
    await linkRevision(db, { oldId: 'old', newId: 'new', oldTitle: 'Spec v1' })
    t['engineering_claims']!.filter(c => c['source_id'] === 'old').forEach(c => { c['status'] = 'proposed' })
    t['engineering_alerts']!.push({ id: 'a9', title: 'Fresh', severity: 'low', status: 'open', new_claim_id: 'c1', related_claim_id: null })
    await keepSuperseded(db, 'old')
    expect(t['engineering_claims']!.filter(c => c['source_id'] === 'old').every(c => c['status'] === 'superseded')).toBe(true)
    expect(t['engineering_alerts']!.find(a => a['id'] === 'a9')!['status']).toBe('resolved')
    await keepSuperseded(db, 'new') // a current file is left alone
    expect(t['engineering_claims']!.filter(c => c['source_id'] === 'new').map(c => c['status'])).toEqual(['proposed', 'approved'])
  })
})
