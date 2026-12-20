import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { GmailPicker, type GmailPick } from '@/components/gmail-picker'
import { BRAND_ICONS } from '@/lib/brand-icons'
import { CONNECTORS } from '@/lib/connectors'
import { notWiredApi, STATUS_LABEL, type Connection, type ConnectionsApi } from '@/lib/connections'
import type { WsNode } from '@/lib/workspace-tree'
import './share-dialog.css'

type Props = {
  workspaces?: WsNode[]
  /** The workspace the import is filed under; null files it at the top level. */
  rootId?: string | null
  /** Creates a workspace without switching to it; resolves to its id, or null when it failed. */
  createFolder?: (name: string, parentId: string | null) => Promise<string | null>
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
export function ConnectSources({ onClose, api = notWiredApi, onImport, returned }: Props) {
  const [working, setWorking] = useState('')
  const [configured, setConfigured] = useState<string[]>([])
  const [connections, setConnections] = useState<Connection[]>([])
  const [connErr, setConnErr] = useState('')
  const [loaded, setLoaded] = useState(false) // until the first answer, show a loading state instead of "not available"
  const [progress, setProgress] = useState('')
  const [imported, setImported] = useState<string[]>([])
  const loadConnections = () => api.list().then(r => { setConfigured(r.configured); setConnections(r.connections); setLoaded(true); return r.connections }).catch(() => { setConnErr('Could not load your connected apps. Close this and try again.'); setLoaded(true); return [] as Connection[] })
  const autoPicked = useRef(false)
  useEffect(() => {
    void loadConnections().then(list => {
      const fresh = returned?.connected ? list.find(c => c.id === returned.connected) : undefined
      if (fresh && !fresh.scope.length && !autoPicked.current) { autoPicked.current = true; if (fresh.provider === 'gmail') openGmail(fresh); else choose(fresh) } // straight into the picker
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const run = async (id: string, label: string, work: () => Promise<void>) => {
    setWorking(id); setConnErr('')
    try { await work(); await loadConnections() } catch (e) { setConnErr(e instanceof Error ? e.message : `${label} failed. Try again.`) }
    setWorking('')
  }
  const providerOf = (id: string) => ({ gdrive: 'google', graph: 'microsoft', jira: 'atlassian', mail: 'gmail' } as Record<string, string>)[id] ?? id
  const connect = (provider: string) => void run(provider, 'Connecting', async () => { window.location.href = await api.start(provider) })
  const syncNow = async (c: Connection) => {
    setImported([]); setDone('')
    setProgress(`Syncing from ${c.provider === 'gmail' ? 'Gmail' : 'Google Drive'}. This can take a minute…`)
    try {
      const files = await api.syncAndFetch(c.id)
      if (files.length && onImport) { setProgress(`Importing ${files.length} file${files.length === 1 ? '' : 's'} into your workspace…`); await onImport(files) }
      setImported(files.map(f => f.name))
      setDone(files.length
        ? `Imported ${files.length} file${files.length === 1 ? '' : 's'} from ${c.account}. They are in your workspace now and tagged as they are analysed. Unchanged files are skipped next time.`
        : c.provider === 'gmail' ? 'No emails found for what you picked. Try a different folder or search.' : 'No files found in the folders you picked. Choose a folder that has documents in it.')
    } finally { setProgress('') }
  }
  const choose = (c: Connection) => void run(c.id, 'Choosing folders', async () => { if (await api.chooseFolders(c.id)) await syncNow(c) })
  const sync = (c: Connection) => void run(c.id, 'Sync', () => syncNow(c))
  const disconnect = async (c: Connection) => {
    if (!window.confirm(`Disconnect ${c.account}? What you already added stays; nothing new will be added.`)) return
    try { await api.disconnect(c.id); await loadConnections() } catch { setConnErr('Could not disconnect. Try again.') }
  }
  const [done, setDone] = useState('')
  // Gmail: a large picker for labels, searches and individual emails.
  const [gm, setGm] = useState<Connection | null>(null)
  const openGmail = (c: Connection) => { setConnErr(''); setGm(c) }
  const importGmail = async (c: Connection, picks: GmailPick[]) => {
    if (!api.addSources) return
    await api.addSources(c.id, picks); setGm(null)
    await run(c.id, 'Adding emails', () => syncNow(c))
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])


  return createPortal(<div className="sh-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="sh-card" role="dialog" aria-modal="true" aria-labelledby="cs-title" style={{ width: 'min(640px, 100%)' }}>
      <header className="sh-head">
        <h2 id="cs-title">Add from your apps</h2>
        <button type="button" className="sh-x" aria-label="Close" onClick={onClose}><X size={16} aria-hidden="true" /></button>
      </header>

      {returned?.failed && <p role="alert" className="sh-error">{failText(returned.failed)}</p>}
      {progress && <p role="status" className="sh-note"><b>{progress}</b></p>}
      <div className="cs-cards">
        {CONNECTORS.map(c => {
          const mine = connections.filter(x => x.provider === providerOf(c.id))
          const ready = configured.includes(providerOf(c.id))
          return <section key={c.id} className="cs-card" aria-label={c.name}>
            <div className="cs-top">
              {BRAND_ICONS[c.id] && <img src={BRAND_ICONS[c.id]} alt="" width={36} height={36} style={{ flex: 'none', objectFit: 'contain' }} />}
              <span className="sh-who" style={{ flex: 1 }}><b>{c.name}</b><small>{c.brings}</small></span>
              {!loaded && <span className="cs-soon" role="status">Loading…</span>}
              {loaded && !ready && <span className="cs-soon" aria-label={`${c.name}: not available yet`}>Not available yet</span>}
            </div>
            {loaded && ready && mine.length === 0 && <button type="button" className="cs-big" disabled={!!working} aria-label={`Connect ${c.name}`} onClick={() => connect(providerOf(c.id))}>{working === providerOf(c.id) ? 'Opening…' : `Connect ${c.name}`}</button>}
            {loaded && mine.map(x => <div key={x.id} className="cs-acct">
              <p className="cs-status"><span className="cs-dot" aria-hidden="true" />{x.status === 'active' ? 'Connected' : STATUS_LABEL[x.status]} · <b>{x.account}</b>{x.status !== 'active' && <> · <button type="button" className="sh-textbtn" onClick={() => connect(providerOf(c.id))}>Sign in again</button></>}</p>
              {x.provider === 'gmail'
                ? <button type="button" className="cs-big" disabled={!!working} onClick={() => openGmail(x)}>{working === x.id ? 'Working…' : 'Add emails'}</button>
                : <button type="button" className="cs-big" disabled={!!working} onClick={() => choose(x)}>{working === x.id ? 'Working…' : `Add files from ${c.name}`}</button>}
              <p className="cs-meta">{x.files} {x.provider === 'gmail' ? 'email or attachment' : 'file'}{x.files === 1 ? '' : 's'} added{x.lastSync ? ` · last synced ${new Date(x.lastSync).toLocaleString()}` : ''}{x.scope.length ? ` · added: ${x.scope.join(', ')}` : ''}</p>
              <p className="cs-meta">{x.scope.length > 0 && <><button type="button" className="sh-textbtn" disabled={!!working} onClick={() => sync(x)}>{working === x.id ? 'Checking…' : x.provider === 'gmail' ? 'Get new emails' : 'Check for new files'}</button> · </>}<button type="button" className="sh-textbtn" onClick={() => void disconnect(x)}>Disconnect</button></p>
            </div>)}
            {loaded && ready && mine.length > 0 && <p className="cs-meta"><button type="button" className="sh-textbtn" disabled={!!working} aria-label={`Connect ${c.name}`} onClick={() => connect(providerOf(c.id))}>Connect another account</button></p>}
          </section>
        })}
      </div>
      {connErr && <p role="alert" className="sh-error">{connErr}</p>}
      {done && <p role="status" className="sh-note">{done}</p>}
      {imported.length > 0 && <ul className="sh-list" aria-label="Imported files">{imported.map((n, i) => <li key={`${n}-${i}`}><span className="sh-who"><b>{n}</b></span></li>)}</ul>}
    </div>
    {gm && <GmailPicker connection={gm} api={api} onClose={() => setGm(null)} onImport={picks => importGmail(gm, picks)} />}
  </div>, document.body)
}
