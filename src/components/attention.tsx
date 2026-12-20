import { Link } from '@tanstack/react-router'
import { Check, CheckCircle2, ChevronRight, RotateCcw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { alertQuestion } from '@/lib/engineering-data'
import type { EngineeringAlert, EngineeringClaim, EngineeringSource } from '@/lib/engineering-data'
import { buildDecisions, handledForYou, sinceSummary, type Decision, type Side } from '@/lib/facts'
import { splitSummary, type Choice } from '@/lib/decide'
import type { SourceChangeRow } from '@/lib/claim-diff'
import { diffSummary } from '@/lib/claim-diff'

type Data = { workspaceId: string; alerts: EngineeringAlert[]; claims: EngineeringClaim[]; sources: EngineeringSource[]; changes: SourceChangeRow[]; locations: Record<string, string> }
const SEVERITIES = ['high', 'medium', 'low'] as const
const LABEL = { high: 'High risk', medium: 'Medium', low: 'Low' } as const
const short = (t: string, n = 140) => t.length > n ? `${t.slice(0, n).trim()}…` : t
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

function Option({ side, label, selected, disabled, onSelect, onOpen }: { side: Side; label: string; selected: boolean; disabled: boolean; onSelect: () => void; onOpen: () => void }) {
  return <div className="at-opt" data-selected={selected || undefined} data-disabled={disabled || undefined}>
    <button type="button" className="at-opt-pick" role="radio" aria-checked={selected} disabled={disabled} onClick={onSelect}>
      <span className="at-opt-top"><span className="at-opt-label">{label}</span><span className="at-opt-tick" aria-hidden="true"><Check size={14} /></span></span>
      <span className="at-opt-value">{side.text}</span>
      {side.claim.evidence_excerpt && <span className="at-opt-quote">“{short(side.claim.evidence_excerpt)}”</span>}
      <span className="at-opt-cta">{selected ? 'Selected' : `Use ${side.text}`}</span>
    </button>
    <button type="button" className="at-opt-file" onClick={onOpen} title="See this in the file">{side.source?.title ?? 'A removed file'}{side.version > 1 ? ` · v${side.version}` : ''}{side.location ? ` · ${side.location}` : ''}<ChevronRight size={12} aria-hidden="true" /></button>
  </div>
}

export function DecisionCard({ d, canEdit, busy, onDecide, onOpenSource, workspaceId }: { d: Decision; canEdit: boolean; busy: boolean; onDecide: (d: Decision, choice: Choice, note: string) => void; onOpenSource: (sourceId: string, quote: string) => void; workspaceId: string }) {
  const [choice, setChoice] = useState<Choice | null>(null)
  const [note, setNote] = useState('')
  const single = !d.b
  const open = (s: Side) => s.source && onOpenSource(s.source.id, s.claim.evidence_excerpt)
  const files = [d.a.source?.title, d.b?.source?.title].filter((x): x is string => !!x)
  const label = choice === 'both' ? (single ? 'Fine as it is' : 'Both are fine') : choice === 'a' ? `Use ${d.a.text}` : choice === 'b' && d.b ? `Use ${d.b.text}` : ''
  return <article className="at-card" data-severity={d.alert.severity} data-busy={busy || undefined} aria-label={d.alert.title}>
    <header className="at-card-head">
      <span className="at-sev" data-severity={d.alert.severity}>{LABEL[d.alert.severity as keyof typeof LABEL] ?? d.alert.severity}</span>
      {d.areas.map(a => <span key={a} className="at-chip">{a}</span>)}
      <Link to="/app" search={{ workspace: workspaceId, ask: alertQuestion(d.alert.title, files), go: true }} className="at-ask">Ask about this</Link>
    </header>
    <h2 className="at-title">{d.alert.title}</h2>
    <p className="at-summary">{splitSummary(d.alert.summary).text}</p>
    <div className="at-opts" role="radiogroup" aria-label={single ? 'What would you like to do?' : 'Which is right?'} data-single={single || undefined}>
      {!single && <p className="at-opts-q">Which is right?</p>}
      <div className="at-opts-grid">
        {!single && <Option side={d.a} label="One file says" selected={choice === 'a'} disabled={!canEdit || busy} onSelect={() => setChoice('a')} onOpen={() => open(d.a)} />}
        {d.b && <Option side={d.b} label="Another file says" selected={choice === 'b'} disabled={!canEdit || busy} onSelect={() => setChoice('b')} onOpen={() => open(d.b!)} />}
        {single && <div className="at-opt" data-solo><div className="at-opt-pick at-opt-static"><span className="at-opt-label">What the file says</span><span className="at-opt-value">{d.a.text}</span>{d.a.claim.evidence_excerpt && <span className="at-opt-quote">“{short(d.a.claim.evidence_excerpt)}”</span>}</div><button type="button" className="at-opt-file" onClick={() => open(d.a)}>{d.a.source?.title ?? 'A removed file'}{d.a.location ? ` · ${d.a.location}` : ''}<ChevronRight size={12} aria-hidden="true" /></button></div>}
      </div>
      {canEdit && <button type="button" role="radio" aria-checked={choice === 'both'} className="at-both" data-selected={choice === 'both' || undefined} disabled={busy} onClick={() => setChoice('both')}><Check size={14} aria-hidden="true" /> {single ? 'This is fine as it is' : 'Both are fine, this is not a real problem'}</button>}
    </div>
    {canEdit && choice && <div className="at-confirm">
      <input className="at-note" aria-label="Why? (optional)" placeholder="Why? (optional, saved with the decision)" value={note} maxLength={300} onChange={e => setNote(e.target.value)} />
      <button type="button" className="at-go" disabled={busy} onClick={() => onDecide(d, choice, note)}>{busy ? 'Saving…' : `Confirm: ${label}`}</button>
      <button type="button" className="at-cancel" disabled={busy} onClick={() => { setChoice(null); setNote('') }}>Cancel</button>
    </div>}
  </article>
}

/** Home: what a person has to decide, a list of what is already decided, and what Footprint handled by itself. */
export function AttentionView({ data, canEdit, busy, onDecide, onReopen, onOpenSource, onUndoLink, lastVisit }: { data: Data; canEdit: boolean; busy: string; onDecide: (d: Decision, choice: Choice, note: string) => void; onReopen: (a: EngineeringAlert) => void; onOpenSource: (id: string, quote: string) => void; onUndoLink: (sourceId: string) => void; lastVisit: number | null }) {
  const [tab, setTab] = useState<'todo' | 'done'>('todo')
  const [severity, setSeverity] = useState<'all' | typeof SEVERITIES[number]>('all')
  const [area, setArea] = useState('')
  const decisions = useMemo(() => buildDecisions(data.alerts, data.claims, data.sources, data.locations), [data])
  const areas = useMemo(() => [...new Set(decisions.flatMap(d => d.areas))].sort(), [decisions])
  const shown = decisions.filter(d => (severity === 'all' || d.alert.severity === severity) && (!area || d.areas.includes(area)))
  const counts = Object.fromEntries(SEVERITIES.map(s => [s, decisions.filter(d => d.alert.severity === s).length]))
  const since = lastVisit ? sinceSummary(lastVisit, data.alerts, data.changes, data.sources) : null
  const handled = handledForYou(data.changes, data.sources)
  const done = data.alerts.filter(a => a.status === 'resolved' || a.status === 'dismissed').sort((a, b) => b.created_at.localeCompare(a.created_at))
  return <>
    <div className="at-tabs" role="tablist" aria-label="Show">
      <button type="button" role="tab" aria-selected={tab === 'todo'} onClick={() => setTab('todo')}>To decide <b>{decisions.length}</b></button>
      <button type="button" role="tab" aria-selected={tab === 'done'} onClick={() => setTab('done')}>Resolved <b>{done.length}</b></button>
    </div>
    {tab === 'todo' && <>
      <p className="at-headline" role="status">{decisions.length === 0 ? <><CheckCircle2 size={20} aria-hidden="true" /> You’re all caught up. Nothing needs a decision.</> : `${decisions.length} ${decisions.length === 1 ? 'conflict needs' : 'conflicts need'} a decision${counts['high'] ? `, ${counts['high']} high risk` : ''}.`}</p>
      {since?.any && <p className="at-since">Since you were last here: {[since.filesChanged && `${since.filesChanged} file${since.filesChanged === 1 ? '' : 's'} changed`, since.linked && `${since.linked} linked to an earlier version`, since.newConflicts && `${since.newConflicts} new conflict${since.newConflicts === 1 ? '' : 's'}`, since.cleared && `${since.cleared} cleared`].filter(Boolean).join(', ')}.</p>}
      {handled.length > 0 && <section className="at-handled" aria-label="Handled for you"><h2>Handled for you</h2>
        <ul>{handled.map(({ change: c, undoable }) => <li key={c.id}><span><b>{c.source_title}</b> now replaces {c.diff.replaces}<i> · {when(c.created_at)} · {diffSummary(c.diff)}{c.diff.alerts_cleared.length ? `; ${c.diff.alerts_cleared.length} conflict${c.diff.alerts_cleared.length === 1 ? '' : 's'} cleared` : ''}</i></span>{canEdit && undoable && c.source_id && <button type="button" className="at-undo" onClick={() => onUndoLink(c.source_id!)}>Not the same document</button>}</li>)}</ul></section>}
      {decisions.length > 1 && <div className="at-filters" role="group" aria-label="Filter what needs attention">
        <button type="button" aria-pressed={severity === 'all'} onClick={() => setSeverity('all')}>All {decisions.length}</button>
        {SEVERITIES.filter(s => counts[s]).map(s => <button key={s} type="button" aria-pressed={severity === s} data-severity={s} onClick={() => setSeverity(s)}>{LABEL[s]} {counts[s]}</button>)}
        {areas.length > 1 && <select className="at-area" aria-label="Area" value={area} onChange={e => setArea(e.target.value)}><option value="">Every area</option>{areas.map(a => <option key={a} value={a}>{a}</option>)}</select>}
      </div>}
      {shown.map(d => <DecisionCard key={d.alert.id} d={d} canEdit={canEdit} busy={busy === d.alert.id} onDecide={onDecide} onOpenSource={onOpenSource} workspaceId={data.workspaceId} />)}
      {decisions.length > 0 && shown.length === 0 && <p className="at-empty">Nothing matches this filter.</p>}
    </>}
    {tab === 'done' && <>
      <p className="at-headline" role="status">{done.length === 0 ? 'Nothing resolved yet. Decisions you make show up here.' : `${done.length} resolved. Reopen any of them if things change.`}</p>
      <ul className="at-resolved">{done.map(a => { const { text, decision } = splitSummary(a.summary); return <li key={a.id} className="at-res" data-busy={busy === a.id || undefined}>
        <span className="at-res-icon" aria-hidden="true"><Check size={16} /></span>
        <div><h3>{a.title}</h3><p>{decision ?? (a.status === 'dismissed' ? 'Closed as not a problem.' : 'Resolved.')}</p>{!decision && text && <p className="at-res-sub">{short(text, 160)}</p>}</div>
        {canEdit && <button type="button" className="at-reopen" disabled={busy === a.id} onClick={() => onReopen(a)}><RotateCcw size={13} aria-hidden="true" /> Reopen</button>}
      </li> })}</ul>
    </>}
  </>
}
