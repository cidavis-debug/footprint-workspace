import { X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { CONNECTORS } from '@/lib/connectors'
import { folderSegments, parseIngest, planFolders, type IngestRecord } from '@/lib/ingest-import'
import type { WsNode } from '@/lib/workspace-tree'
import './share-dialog.css'

type Props = {
  workspaces: WsNode[]
  /** The workspace the import is filed under; null files it at the top level. */
  rootId: string | null
  /** Creates a workspace without switching to it; resolves to its id, or null when it failed. */
  createFolder: (name: string, parentId: string | null) => Promise<string | null>
  onClose: () => void
}

/** Connect sources: the connector list, plus review-and-apply of ingest output (tags and suggested folders). */
export function ConnectSources({ workspaces, rootId, createFolder, onClose }: Props) {
  const [records, setRecords] = useState<IngestRecord[] | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const plan = useMemo(() => records ? planFolders(workspaces, records, rootId) : null, [records, workspaces, rootId])

  const load = async (file: File | undefined) => {
    if (!file) return
    setDone(''); setNote('')
    const res = parseIngest(await file.text())
    if (res.error) { setRecords(null); setNote(res.error); return }
    setRecords(res.records)
    if (res.skipped) setNote(`${res.skipped} row${res.skipped === 1 ? '' : 's'} without a name ${res.skipped === 1 ? 'was' : 'were'} skipped.`)
  }

  const apply = async () => {
    if (!plan || !plan.creates.length) return
    setBusy(true); setNote('')
    const ids = new Map<string, string>()
    let made = 0
    for (const c of plan.creates) {
      const parent = c.parentKey ? ids.get(c.parentKey) ?? null : c.parentId
      if (c.parentKey && !parent) break // a parent failed; do not file its children elsewhere
      const id = await createFolder(c.name, parent)
      if (!id) { setNote(`Stopped after ${made} of ${plan.creates.length} folders. The rest were not created.`); break }
      ids.set(c.key, id); made++
    }
    setBusy(false)
    if (made === plan.creates.length) setDone(`Created ${made} folder${made === 1 ? '' : 's'}.`)
  }

  const review = records?.filter(r => r.needsReview).length ?? 0

  return <div className="sh-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="sh-card" role="dialog" aria-modal="true" aria-labelledby="cs-title" style={{ width: 'min(640px, 100%)' }}>
      <header className="sh-head">
        <h2 id="cs-title">Connect sources</h2>
        <button type="button" className="sh-x" aria-label="Close" onClick={onClose}><X size={16} aria-hidden="true" /></button>
      </header>

      <h3>Connectors</h3>
      <ul className="sh-list">
        {CONNECTORS.map(c => <li key={c.id}>
          <span className="sh-who"><b>{c.name}</b><small>{c.brings}</small></span>
          <button type="button" disabled aria-label={`${c.name}: not connected yet`}>{c.live ? 'Connect' : 'Not available yet'}</button>
        </li>)}
      </ul>
      <p className="sh-note">Connectors run in a separate service that is not wired into this app yet. Until then, bring in what a connector fetched by loading its ingest output below.</p>

      <h3>Import ingest output</h3>
      <input type="file" accept="application/json,.json" aria-label="Ingest output file" onChange={e => void load(e.target.files?.[0])} />
      {note && <p role="status" className="sh-note">{note}</p>}
      {records && plan && <>
        <p className="sh-note">{records.length} file{records.length === 1 ? '' : 's'}{review ? `, ${review} flagged for review` : ''}. {plan.creates.length ? `${plan.creates.length} new folder${plan.creates.length === 1 ? '' : 's'} to create.` : 'All suggested folders already exist.'}</p>
        <ul className="sh-list" aria-label="Files to import">
          {records.map((r, i) => <li key={`${r.name}-${i}`}>
            <span className="sh-who"><b>{r.name}</b><small>{[r.role, r.revision && `rev ${r.revision}`, r.status, ...r.tags.slice(0, 4)].filter(Boolean).join(' · ')}</small></span>
            <span className="sh-role">{folderSegments(r.suggestedFolder).join(' / ') || 'No folder suggested'}{r.needsReview ? ' · review' : ''}</span>
          </li>)}
        </ul>
        <p className="sh-note">This creates the folders in your tree. Files and tags stay where they are until you upload the files themselves.</p>
        <div className="sh-invite">
          <button type="button" disabled={busy || !plan.creates.length} onClick={() => void apply()}>{busy ? 'Creating…' : 'Create suggested folders'}</button>
        </div>
      </>}
      {done && <p role="status" className="sh-note">{done}</p>}
    </div>
  </div>
}
