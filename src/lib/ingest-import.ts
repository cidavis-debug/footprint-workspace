import type { WsNode } from '@/lib/workspace-tree'

/** One record from the harness ingest step (`fh ingest` output). Only the fields the app uses. */
export type IngestRecord = {
  name: string
  role: string
  tags: string[]
  revision: string
  status: string
  confidence: number | null
  needsReview: boolean
  why: string[]
  suggestedFolder: string
  sha256: string
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const strList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map(x => x.trim()) : [])

/** Reads ingest output: either a JSON array of records or an object with a `records` array. Bad rows are reported, not guessed at. */
export function parseIngest(text: string): { records: IngestRecord[]; skipped: number; error?: string } {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { return { records: [], skipped: 0, error: 'That file is not valid JSON.' } }
  const rows = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { records?: unknown }).records) ? (raw as { records: unknown[] }).records : null
  if (!rows) return { records: [], skipped: 0, error: 'Expected a list of records (or an object with a "records" list).' }
  const records: IngestRecord[] = []
  let skipped = 0
  for (const r of rows) {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>
    const name = str(o.name) || str(o.title)
    if (!name) { skipped++; continue }
    const conf = typeof o.confidence === 'number' && Number.isFinite(o.confidence) ? o.confidence : null
    records.push({
      name, role: str(o.role), tags: strList(o.tags).filter(t => !t.startsWith('folder:')), revision: str(o.revision), status: str(o.status),
      confidence: conf, needsReview: o.needs_review === true || (conf !== null && conf < 0.5), why: strList(o.why),
      suggestedFolder: str(o.suggested_folder), sha256: str(o.sha256),
    })
  }
  return { records, skipped }
}

export const folderSegments = (path: string) => path.split('/').map(s => s.trim()).filter(Boolean)

export type FolderCreate = { key: string; name: string; parentKey: string | null; parentId: string | null }
export type FolderPlan = {
  /** Folders to create, parents before children. `parentId` is set when the parent already exists. */
  creates: FolderCreate[]
  /** For each record name: the existing workspace id or planned key its folder resolves to (null = no suggestion). */
  placement: Map<string, { id: string | null; key: string | null }>
}

/** Matches suggested folder paths to existing workspaces by name (case-insensitive, any depth) under `rootId`, and lists the folders still missing. */
export function planFolders(workspaces: WsNode[], records: IngestRecord[], rootId: string | null): FolderPlan {
  const childOf = (parent: string | null, name: string) => workspaces.find(w => (w.parent_id ?? null) === parent && w.name.toLowerCase() === name.toLowerCase())
  const creates: FolderCreate[] = []
  const planned = new Map<string, string>() // path key -> key
  const placement: FolderPlan['placement'] = new Map()
  for (const rec of records) {
    const segs = folderSegments(rec.suggestedFolder)
    if (!segs.length) { placement.set(rec.name, { id: null, key: null }); continue }
    let parentId: string | null = rootId
    let parentKey: string | null = null
    let missing = false
    for (const seg of segs) {
      if (!missing) {
        const hit = childOf(parentId, seg)
        if (hit) { parentId = hit.id; continue }
        missing = true
      }
      const key: string = `${parentKey ?? parentId ?? 'root'}/${seg.toLowerCase()}`
      if (!planned.has(key)) { planned.set(key, key); creates.push({ key, name: seg, parentKey, parentId: parentKey ? null : parentId }) }
      parentKey = key
    }
    placement.set(rec.name, missing ? { id: null, key: parentKey } : { id: parentId, key: null })
  }
  return { creates, placement }
}
