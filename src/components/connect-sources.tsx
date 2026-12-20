import { X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BRAND_ICONS } from '@/lib/brand-icons'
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
  /** What the provider redirect said when the user came back: a new connection id, or why it failed. */
  returned?: { connected?: string; failed?: string } | null
}

const FAIL_TEXT: Record<string, string> = {
  cancelled: 'Google sign-in was cancelled, so nothing was connected.',
  expired: 'That sign-in took too long and expired. Click Connect and try again.',
}
const failText = (why: string) => FAIL_TEXT[why] ?? `Google sign-in finished but we could not save the connection (${why}). Click Connect to try again.`

/** Connectors: the connector list, plus review-and-apply of an ingest export (tags and suggested folders). */
export function ConnectSources({ workspaces, rootId, createFolder, onClose, api = notWiredApi, onImport, returned }: Props) {
  const [working, setWorking] = useState('')
  const [configured, setConfigured] = useState<string[]>([])
  const [connections, setConnections] = useState<Connection[]>([])
  const [connErr, setConnErr] = useState('')
  const [progress, setProgress] = useState('')
  const [imported, setImported] = useState<string[]>([])
  const loadConnections = () => api.list().then(r => { setConfigured(r.configured); setConnections(r.connections); return r.connections }).catch(() => { setConnErr('Could not load your connections.'); return [] as Connection[] })
  const autoPicked = useRef(false)
  useEffect(() => {
    void loadConnections().then(list => {
      const fresh = returned?.connected ? list.find(c => c.id === returned.connected) : undefined
      if (fresh && !fresh.scope.length && !autoPicked.current) { autoPicked.current = true; choose(fresh) } // straight into the folder picker
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const run = async (id: string, label: string, work: () => Promise<void>) => {
    setWorking(id); setConnErr('')
    try { await work(); await loadConnections() } catch (e) { setConnErr(e instanceof Error ? e.message : `${label} failed. Try again.`) }
    setWorking('')
  }
  const providerOf = (id: string) => ({ gdrive: 'google', graph: 'microsoft', jira: 'atlassian' } as Record<string, string>)[id] ?? id
  const connect = (provider: string) => void run(provider, 'Connecting', async () => { window.location.href = await api.start(provider) })
  const syncNow = async (c: Connection) => {
    setImported([]); setDone('')
    setProgress('Syncing your files from Google Drive. This can take a minute…')
    try {
      const files = await api.syncAndFetch(c.id)
      if (files.length && onImport) { setProgress(`Importing ${files.length} file${files.length === 1 ? '' : 's'} into your workspace…`); await onImport(files) }
      setImported(files.map(f => f.name))
      setDone(files.length
        ? `Imported ${files.length} file${files.length === 1 ? '' : 's'} from ${c.account}. They are in your workspace now and tagged as they are analysed. Unchanged files are skipped next time.`
        : 'No files found in the folders you picked. Choose a folder that has documents in it.')
    } finally { setProgress('') }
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

  return createPortal(<div className="sh-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="sh-card" role="dialog" aria-modal="true" aria-labelledby="cs-title" style={{ width: 'min(640px, 100%)' }}>
      <header className="sh-head">
        <h2 id="cs-title">Connectors</h2>
        <button type="button" className="sh-x" aria-label="Close" onClick={onClose}><X size={16} aria-hidden="true" /></button>
      </header>

      {returned?.failed && <p role="alert" className="sh-error">{failText(returned.failed)}</p>}
      {returned?.connected && !progress && !done && <p role="status" className="sh-note"><b>Connected{connections.find(c => c.id === returned.connected)?.account ? ` as ${connections.find(c => c.id === returned.connected)!.account}` : ''}.</b> {connections.find(c => c.id === returned.connected)?.scope.length ? '' : 'Next: pick what to import with “Add files” below.'}</p>}
      {progress && <p role="status" className="sh-note"><b>{progress}</b></p>}
      <h3>Connectors</h3>
      <div className="cs-cards">
        {CONNECTORS.map(c => {
          const mine = connections.filter(x => x.provider === providerOf(c.id))
          const ready = configured.includes(providerOf(c.id))
          return <section key={c.id} className="cs-card" aria-label={c.name}>
            <div className="cs-top">
              {BRAND_ICONS[c.id] && <img src={BRAND_ICONS[c.id]} alt="" width={36} height={36} style={{ flex: 'none', objectFit: 'contain' }} />}
              <span className="sh-who" style={{ flex: 1 }}><b>{c.name}</b><small>{c.brings}</small></span>
              {!ready && <span className="cs-soon" aria-label={`${c.name}: not available yet`}>Not available yet</span>}
            </div>
            {ready && mine.length === 0 && <button type="button" className="cs-big" disabled={!!working} aria-label={`Connect ${c.name}`} onClick={() => connect(providerOf(c.id))}>{working === providerOf(c.id) ? 'Opening…' : `Connect ${c.name}`}</button>}
            {mine.map(x => <div key={x.id} className="cs-acct">
              <p className="cs-status"><span className="cs-dot" aria-hidden="true" />{x.status === 'active' ? 'Connected' : STATUS_LABEL[x.status]} · <b>{x.account}</b>{x.status !== 'active' && <> · <button type="button" className="sh-textbtn" onClick={() => connect(providerOf(c.id))}>Sign in again</button></>}</p>
              <button type="button" className="cs-big" disabled={!!working} onClick={() => choose(x)}>{working === x.id ? 'Working…' : `Add files from ${c.name}`}</button>
              <p className="cs-meta">{x.files} file{x.files === 1 ? '' : 's'} imported{x.lastSync ? ` · last synced ${new Date(x.lastSync).toLocaleString()}` : ''}{x.scope.length ? ` · folders: ${x.scope.join(', ')}` : ''}</p>
              <p className="cs-meta">{x.scope.length > 0 && <><button type="button" className="sh-textbtn" disabled={!!working} onClick={() => sync(x)}>{working === x.id ? 'Syncing…' : 'Sync now'}</button> · </>}<button type="button" className="sh-textbtn" onClick={() => void disconnect(x)}>Disconnect</button></p>
            </div>)}
            {ready && mine.length > 0 && <p className="cs-meta"><button type="button" className="sh-textbtn" disabled={!!working} aria-label={`Connect ${c.name}`} onClick={() => connect(providerOf(c.id))}>Connect another account</button></p>}
          </section>
        })}
      </div>
      {connErr && <p role="alert" className="sh-error">{connErr}</p>}
      <p className="sh-note">Tool not listed yet? You can still bring its files in below.</p>

      <h3>Import organized files</h3>
      <p className="sh-note">Have a file list exported from Footprint's ingest tool? Load it to create the folders and tags it suggests.</p>
      <input type="file" accept="application/json,.json" aria-label="Organized files (.json)" onChange={e => void load(e.target.files?.[0])} />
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
      {imported.length > 0 && <ul className="sh-list" aria-label="Imported files">{imported.map((n, i) => <li key={`${n}-${i}`}><span className="sh-who"><b>{n}</b></span></li>)}</ul>}
    </div>
  </div>, document.body)
}
