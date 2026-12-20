import { useMemo, useState } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import { buildFacts, factHistory, type Fact } from '@/lib/facts'
import type { EngineeringAlert, EngineeringClaim, EngineeringSource } from '@/lib/engineering-data'
import type { SourceChangeRow } from '@/lib/claim-diff'

type Data = { alerts: EngineeringAlert[]; claims: EngineeringClaim[]; sources: EngineeringSource[]; changes: SourceChangeRow[]; locations: Record<string, string> }
const CHIP: Record<string, string> = { disagree: 'Files disagree', agreed: 'Files agree', single: 'One file' }
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

function Row({ fact, changes, onOpenSource, onDecide }: { fact: Fact; changes: SourceChangeRow[]; onOpenSource: (id: string, quote: string) => void; onDecide: () => void }) {
  const [open, setOpen] = useState(false)
  const history = useMemo(() => open ? factHistory(fact, changes) : [], [open, fact, changes])
  const from = fact.current?.side
  return <li className="dv-row" data-state={fact.state} data-open={open}>
    <button type="button" className="dv-main" aria-expanded={open} onClick={() => setOpen(o => !o)}>
      <ChevronRight size={14} className="ax-chev" aria-hidden="true" />
      <span className="dv-name"><b>{fact.subject}</b><i>{fact.attribute}</i></span>
      <span className="dv-value">{fact.state === 'disagree' && !fact.current ? 'Not settled' : fact.current?.text ?? '—'}{fact.state === 'disagree' && fact.current && <em> (suggested)</em>}</span>
      <span className="dv-from">{from?.source ? `${from.source.title}${from.version > 1 ? ` v${from.version}` : ''}` : ''}</span>
      <span className="dv-chip" data-state={fact.state}>{fact.approved && fact.state !== 'disagree' ? 'Approved' : CHIP[fact.state]}</span>
    </button>
    {open && <div className="dv-detail">
      {fact.current && <p className="dv-why">{fact.state === 'disagree' ? 'Suggested because: ' : ''}{fact.current.reason}</p>}
      <ul className="dv-values">{fact.values.map(v => <li key={v.key}><b>{v.text}</b>{v.sides.map(s => <span key={s.claim.id}> <button type="button" className="site-link" onClick={() => s.source && onOpenSource(s.source.id, s.claim.evidence_excerpt)}>{s.source?.title ?? 'a file'}</button>{s.location ? ` (${s.location})` : ''}</span>)}</li>)}</ul>
      {fact.state === 'disagree' && fact.alerts.length > 0 && <button type="button" className="at-undo" onClick={onDecide}>Decide which is right</button>}
      {history.length > 0 && <div className="dv-history"><p className="lp-mono">History</p><ul>{history.map((h, i) => <li key={i}>{when(h.date)}: <span className="radar-old">{h.from}</span> → <span className="radar-new">{h.to}</span> in {h.file}</li>)}</ul></div>}
    </div>}
  </li>
}

/** Every design fact with its current value and where it comes from. Disagreements first. */
export function DesignView({ data, onOpenSource, onDecide }: { data: Data; onOpenSource: (id: string, quote: string) => void; onDecide: () => void }) {
  const facts = useMemo(() => buildFacts(data.claims, data.sources, data.alerts, data.locations), [data])
  const areas = useMemo(() => [...new Set(facts.flatMap(f => f.areas))].sort(), [facts])
  const [q, setQ] = useState(''), [area, setArea] = useState(''), [only, setOnly] = useState(false)
  const shown = facts.filter(f => (!only || f.state === 'disagree') && (!area || f.areas.includes(area)) && `${f.subject} ${f.attribute} ${f.current?.text ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))
  const disagree = facts.filter(f => f.state === 'disagree').length
  if (facts.length === 0) return <div className="at-empty"><h2 className="font-heading text-h2">Nothing here yet.</h2><p>Add files and Footprint will list every value it finds, like voltages, limits and interfaces, with the file each one comes from.</p></div>
  return <>
    <p className="at-headline">{facts.length} design facts{disagree ? `, ${disagree} where files disagree` : ', all consistent'}.</p>
    <div className="dv-tools"><label className="dv-search"><Search size={15} aria-hidden="true" /><input aria-label="Search design facts" placeholder="Search facts" value={q} onChange={e => setQ(e.target.value)} /></label>
      {areas.length > 1 && <select className="at-area" aria-label="Area" value={area} onChange={e => setArea(e.target.value)}><option value="">Every area</option>{areas.map(a => <option key={a} value={a}>{a}</option>)}</select>}
      {disagree > 0 && <label className="dv-only"><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} /> Only disagreements</label>}</div>
    <ul className="dv-list" aria-label="Design facts">{shown.map(f => <Row key={f.id} fact={f} changes={data.changes} onOpenSource={onOpenSource} onDecide={onDecide} />)}</ul>
    {shown.length === 0 && <p className="at-empty">No facts match.</p>}
  </>
}
