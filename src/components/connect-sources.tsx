import { X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { CONNECTORS } from '@/lib/connectors'
import { notWiredApi, STATUS_LABEL, type Connection, type ConnectionsApi } from '@/lib/connections'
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
  /** Connector backend; defaults to one that reports nothing configured. */
  api?: ConnectionsApi
  /** Hands files fetched from a connected account to the app's normal upload and analysis. */
  onImport?: (files: File[]) => Promise<void>
}

/** Connect sources: the connector list, plus review-and-apply of ingest output (tags and suggested folders). */
export function ConnectSources({ workspaces, rootId, createFolder, onClose, api = notWiredApi, onImport }: Props) {
  const [working, setWorking] = useState('')
  const [configured, setConfigured] = useState<string[]>([])
  const [connections, setConnections] = useState<Connection[]>([])
  const [connErr, setConnErr] = useState('')
  const loadConnections = () => api.list().then(r => { setConfigured(r.configured); setConnections(r.connections) }).catch(() => setConnErr('Could not load your connections.'))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void loadConnections() }, [])
  const run = async (id: string, label: string, work: () => Promise<void>) => {
    setWorking(id); setConnErr('')
    try { await work(); await loadConnections() } catch (e) { setConnErr(e instanceof Error ? e.message : `${label} failed. Try again.`) }
    setWorking('')
  }
  const providerOf = (id: string) => ({ gdrive: 'google', graph: 'microsoft', jira: 'atlassian' } as Record<string, string>)[id] ?? id
  const connect = (provider: string) => void run(provider, 'Connecting', async () => { window.location.href = await api.start(provider) })
  const syncNow = async (c: Connection) => {
    const files = await api.syncAndFetch(c.id)
    if (files.length && onImport) await onImport(files)
    setDone(`Fetched ${files.length} file${files.length === 1 ? '' : 's'} from ${c.account}. Unchanged ones are skipped on import.`)
  }
  const choose = (c: Connection) => void run(c.id, 'Choosing folders', async () => { if (await api.chooseFolders(c.id)) await syncNow(c) })
  const sync = (c: Connection) => void run(c.id, 'Sync', () => syncNow(c))
  const disconnect = async (c: Connection) => {
    if (!window.confirm(`Disconnect ${c.account}? Files already imported stay; nothing new will sync.`)) return
    try { await api.disconnect(c.id); await loadConnections() } catch { setConnErr('Could not disconnect. Try again.') }
  }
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
        {CONNECTORS.map(c => {
          const mine = connections.filter(x => x.provider === providerOf(c.id))
          const ready = configured.includes(providerOf(c.id))
          return <li key={c.id}>
            <span className="sh-who"><b>{c.name}</b><small>{c.brings}</small></span>
            {ready
              ? <button type="button" className="sh-linkbtn" disabled={!!working} aria-label={`Connect ${c.name}`} onClick={() => connect(providerOf(c.id))}>{working === providerOf(c.id) ? 'Opening…' : mine.length ? 'Add another account' : 'Connect'}</button>
              : <button type="button" disabled aria-label={`${c.name}: not available yet`}>Not available yet</button>}
            {mine.map(x => <div key={x.id} className="sh-who" style={{ flexBasis: '100%' }}>
              <small><b>{x.account}</b> · {STATUS_LABEL[x.status]}{x.status === 'needs_reauth' && <> · <button type="button" className="sh-textbtn" onClick={() => connect(providerOf(c.id))}>Sign in again</button></>} · {x.files} file{x.files === 1 ? '' : 's'}{x.lastSync ? ` · synced ${new Date(x.lastSync).toLocaleString()}` : ''}{x.scope.length ? ` · ${x.scope.join(', ')}` : ''} · <button type="button" className="sh-textbtn" disabled={!!working} onClick={() => choose(x)}>{x.scope.length ? 'Add folders' : 'Choose folders'}</button>{x.scope.length > 0 && <> · <button type="button" className="sh-textbtn" disabled={!!working} onClick={() => sync(x)}>{working === x.id ? 'Syncing…' : 'Sync now'}</button></>} · <button type="button" className="sh-textbtn" onClick={() => void disconnect(x)}>Disconnect</button></small>
            </div>)}
          </li>
        })}
      </ul>
      {connErr && <p role="alert" className="sh-error">{connErr}</p>}
      <p className="sh-note">A connector shows Connect only when the server has its credentials. Until then, bring in what a connector fetched by loading its ingest output below.</p>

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
