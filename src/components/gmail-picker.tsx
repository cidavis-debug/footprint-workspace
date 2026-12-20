import { Loader2, Mail, Paperclip, Search, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Connection, ConnectionsApi, MailRow } from '@/lib/connections'
import './gmail-picker.css'

type Label = { ref: string; name: string }
export type GmailPick = { ref: string; name: string; kind: 'gmail' | 'gmail-msg' | 'gmail-noatt' | 'gmail-msg-noatt' }
type Props = { connection: Connection; api: ConnectionsApi; onClose: () => void; onImport: (picks: GmailPick[]) => Promise<void> }

const fromName = (f: string) => f.replace(/<.*$/, '').replace(/"/g, '').trim() || f
const when = (iso: string) => { const d = new Date(iso), now = new Date(); return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) }) }
/** A Gmail search that means "this label plus these words", for syncing everything that matches. */
const labelTerm = (l: Label) => l.ref === 'label:INBOX' ? 'in:inbox' : l.ref === 'label:SENT' ? 'in:sent' : l.ref === 'label:STARRED' ? 'is:starred' : l.ref === 'label:IMPORTANT' ? 'is:important' : `label:${l.name.toLowerCase().replace(/\s+/g, '-')}`

/** Large Gmail picker: labels on the left, a Gmail search on top, checkable emails in the middle. */
export function GmailPicker({ connection, api, onClose, onImport }: Props) {
  const [labels, setLabels] = useState<Label[]>([])
  const [label, setLabel] = useState<Label | null>(null)
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<MailRow[]>([])
  const [next, setNext] = useState('')
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  const [err, setErr] = useState('')
  const [picked, setPicked] = useState<Map<string, MailRow>>(new Map())
  const [busy, setBusy] = useState(false)
  const [withFiles, setWithFiles] = useState(true) // attachments come along unless the user opts out
  const suffix = withFiles ? '' : '-noatt'
  const req = useRef(0)

  useEffect(() => { void api.browse?.(connection.id).then(setLabels).catch(() => { /* the list still works without the sidebar */ }) }, [api, connection.id])
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 400); return () => clearTimeout(t) }, [text])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const load = useCallback(async (page: string) => {
    const id = ++req.current
    if (page) setMore(true); else { setLoading(true); setRows([]); setNext('') }
    setErr('')
    try {
      const r = await api.messages!(connection.id, { label: label?.ref.slice(6), q: q || undefined, page: page || undefined })
      if (id !== req.current) return
      setRows(prev => page ? [...prev, ...r.items] : r.items); setNext(r.next)
    } catch (e) { if (id === req.current) setErr(e instanceof Error ? e.message : 'Could not load emails.') }
    if (id === req.current) { setLoading(false); setMore(false) }
  }, [api, connection.id, label, q])
  useEffect(() => { void load('') }, [load])

  const toggle = (m: MailRow) => setPicked(p => { const n = new Map(p); if (n.has(m.id)) n.delete(m.id); else n.set(m.id, m); return n })
  const allOn = rows.length > 0 && rows.every(m => picked.has(m.id))
  const toggleAll = () => setPicked(p => { const n = new Map(p); rows.forEach(m => allOn ? n.delete(m.id) : n.set(m.id, m)); return n })
  const go = async (picks: GmailPick[]) => { setBusy(true); try { await onImport(picks) } catch (e) { setErr(e instanceof Error ? e.message : 'Could not add the emails. Try again.'); setBusy(false) } }
  const importPicked = () => void go([...picked.values()].map(m => ({ ref: `msg:${m.id}`, name: m.subject.slice(0, 80), kind: `gmail-msg${suffix}` as GmailPick['kind'] })))
  const importAll = () => {
    const search = [label ? labelTerm(label) : '', q].filter(Boolean).join(' ')
    void go(q || !label ? [{ ref: `q:${search || 'in:anywhere'}`, name: label && !q ? label.name : `Search: ${search}`, kind: `gmail${suffix}` as GmailPick['kind'] }] : [{ ref: label.ref, name: label.name, kind: `gmail${suffix}` as GmailPick['kind'] }])
  }
  const scope = q ? 'this search' : label ? `"${label.name}"` : 'all mail'

  return createPortal(<div className="gp-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="gp" role="dialog" aria-modal="true" aria-label="Add emails from Gmail">
      <header className="gp-head">
        <Mail size={18} aria-hidden="true" /><b>Add emails from Gmail</b><span className="gp-acct">{connection.account}</span>
        <label className="gp-search"><Search size={15} aria-hidden="true" />
          <input type="search" autoFocus aria-label="Search Gmail" placeholder="Search your email, e.g. from:supplier has:attachment" value={text} onChange={e => setText(e.target.value)} />
        </label>
        <button type="button" className="gp-x" aria-label="Close" onClick={onClose}><X size={16} aria-hidden="true" /></button>
      </header>
      <div className="gp-body">
        <nav className="gp-labels" aria-label="Gmail folders">
          <button type="button" className={!label ? 'on' : ''} onClick={() => setLabel(null)}>All mail</button>
          {labels.map(l => <button key={l.ref} type="button" className={label?.ref === l.ref ? 'on' : ''} onClick={() => setLabel(l)}>{l.name}</button>)}
        </nav>
        <section className="gp-list" aria-label="Emails">
          <div className="gp-bar">
            <label><input type="checkbox" checked={allOn} onChange={toggleAll} disabled={!rows.length} /> Select all</label>
            <span aria-live="polite">{picked.size} selected</span>
          </div>
          <div className="gp-rows">
            {loading && <p className="gp-state"><Loader2 size={16} className="gp-spin" aria-hidden="true" /> Loading emails…</p>}
            {!loading && err && <p className="gp-state gp-bad" role="alert">{err} <button type="button" onClick={() => void load('')}>Try again</button></p>}
            {!loading && !err && rows.length === 0 && <p className="gp-state">No emails match {q ? `"${q}"` : 'this label'}.</p>}
            {!loading && rows.map(m => <label key={m.id} className={`gp-row${picked.has(m.id) ? ' on' : ''}`}>
              <input type="checkbox" checked={picked.has(m.id)} onChange={() => toggle(m)} />
              <span className="gp-from">{fromName(m.from)}</span>
              <span className="gp-sub"><b>{m.subject}</b><em> {m.snippet}</em></span>
              <span className="gp-clip">{m.attachments > 0 && <Paperclip size={14} aria-label={`${m.attachments} attachment${m.attachments === 1 ? '' : 's'}`} />}</span>
              <time dateTime={m.date}>{when(m.date)}</time>
            </label>)}
            {!loading && next && <button type="button" className="gp-more" disabled={more} onClick={() => void load(next)}>{more ? 'Loading…' : 'Load more'}</button>}
          </div>
        </section>
      </div>
      <footer className="gp-foot">
        <label className="gp-att"><input type="checkbox" checked={withFiles} onChange={e => setWithFiles(e.target.checked)} /> Include attachments</label>
        <button type="button" className="gp-alt" disabled={busy || loading} onClick={importAll} title="Adds every matching email now and any new ones later">Add all emails in {scope} and keep them up to date</button>
        <button type="button" className="gp-go" disabled={busy || picked.size === 0} onClick={importPicked}>{busy ? 'Adding…' : picked.size ? `Add ${picked.size} email${picked.size === 1 ? '' : 's'}` : 'Add selected emails'}</button>
      </footer>
    </div>
  </div>, document.body)
}
