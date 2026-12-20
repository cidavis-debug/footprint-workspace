import { describe, expect, it } from 'vitest'
import { parseIngest, planFolders } from '@/lib/ingest-import'
import type { WsNode } from '@/lib/workspace-tree'

const ws: WsNode[] = [
  { id: 'atlas', name: 'Atlas', parent_id: null },
  { id: 'ctl', name: 'Controls', parent_id: 'atlas' },
]
const rec = (name: string, folder: string) => `{"name":"${name}","suggested_folder":"${folder}","tags":["power","folder:x"],"confidence":0.9}`

describe('parseIngest', () => {
  it('reads a list or a {records} object, drops folder: tags, skips nameless rows', () => {
    const a = parseIngest(`[${rec('a.pdf', 'Atlas/Power')}, {"role":"bom"}]`)
    expect(a.records).toHaveLength(1); expect(a.skipped).toBe(1)
    expect(a.records[0].tags).toEqual(['power'])
    expect(parseIngest(`{"records":[${rec('b.pdf', '')}]}`).records).toHaveLength(1)
  })
  it('flags low confidence for review and rejects bad input', () => {
    expect(parseIngest('[{"name":"x","confidence":0.2}]').records[0].needsReview).toBe(true)
    expect(parseIngest('nope').error).toBeTruthy()
    expect(parseIngest('{"a":1}').error).toBeTruthy()
  })
})

describe('planFolders', () => {
  it('reuses existing folders case-insensitively and plans only the missing ones, at any depth', () => {
    const { records } = parseIngest(`[${rec('1', 'atlas/controls/Interfaces')}, ${rec('2', 'Atlas/Power/Test/Cells/Deep')}, ${rec('3', 'Atlas/Power/Test')}, ${rec('4', '')}]`)
    const plan = planFolders(ws, records, null)
    expect(plan.creates.map(c => c.name)).toEqual(['Interfaces', 'Power', 'Test', 'Cells', 'Deep'])
    expect(plan.creates[0]).toMatchObject({ parentId: 'ctl', parentKey: null })
    expect(plan.creates[1]).toMatchObject({ parentId: 'atlas' })
    expect(plan.creates[2].parentKey).toBe(plan.creates[1].key)
    expect(plan.placement.get('4')).toEqual({ id: null, key: null })
    expect(plan.placement.get('3')?.key).toBe(plan.creates[2].key)
  })
  it('places under a chosen root and resolves fully existing paths without creating anything', () => {
    const { records } = parseIngest(`[${rec('1', 'Controls')}]`)
    const plan = planFolders(ws, records, 'atlas')
    expect(plan.creates).toEqual([]); expect(plan.placement.get('1')).toEqual({ id: 'ctl', key: null })
  })
})
