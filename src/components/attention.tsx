import { Link } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { Button } from '@/design-system/footprint-0a8b1a'
import { SeverityBadge } from '@/components/engineering-context'
import { alertQuestion } from '@/lib/engineering-data'
import type { EngineeringAlert, EngineeringClaim, EngineeringSource } from '@/lib/engineering-data'
import { buildDecisions, handledForYou, sinceSummary, type Decision, type Side } from '@/lib/facts'
import type { Choice } from '@/lib/decide'
import type { SourceChangeRow } from '@/lib/claim-diff'
import { diffSummary } from '@/lib/claim-diff'

type Data = { workspaceId: string; alerts: EngineeringAlert[]; claims: EngineeringClaim[]; sources: EngineeringSource[]; changes: SourceChangeRow[]; locations: Record<string, string> }
const SEVERITIES = ['high', 'medium', 'low'] as const
const short = (t: string, n = 150) => t.length > n ? `${t.slice(0, n).trim()}…` : t
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

function Tile({ side, label, suggested, reason, canEdit, busy, onPick, onOpen, pickLabel }: { side: Side; label: string; suggested: boolean; reason?: string; canEdit: boolean; busy: boolean; onPick: () => void; onOpen: () => void; pickLabel: string }) {
  const file = side.source?.title ?? 'A file removed since'
  return <div className="at-tile" data-suggested={suggested || undefined}>
    <p className="at-tile-label lp-mono">{label}{suggested && <b className="at-suggested">Suggested</b>}</p>
    <p className="at-value">{side.text}</p>
    <p className="at-file"><button type="button" className="site-link" onClick={onOpen}>{file}</button>{side.version > 1 ? ` · v${side.version}` : ''}{side.location ? ` · ${side.location}` : ''}</p>
    {side.claim.evidence_excerpt && <blockquote className="at-quote">“{short(side.claim.evidence_excerpt)}”</blockquote>}
    {suggested && reason && <p className="at-reason">{reason}</p>}
    {canEdit && <Button size="sm" variant={suggested ? 'primary' : 'quiet'} disabled={busy} onClick={onPick}>{pickLabel}</Button>}
  </div>
}

export function DecisionCard({ d, canEdit, busy, onDecide, onOpenSource, askHref }: { d: Decision; canEdit: boolean; busy: boolean; onDecide: (d: Decision, choice: Choice, note: string) => void; onOpenSource: (sourceId: string, quote: string) => void; askHref: string }) {
  const [note, setNote] = useState('')
  const open = (s: Side) => s.source && onOpenSource(s.source.id, s.claim.evidence_excerpt)
  const single = !d.b
  return <article className="at-card" aria-label={d.alert.title}>
    <div className="at-card-head"><SeverityBadge severity={d.alert.severity} />{d.areas.map(a => <span key={a} className="at-chip">{a}</span>)}</div>
    <h2 className="font-heading text-h2">{d.alert.title}</h2>
    <p className="at-summary">{d.alert.summary.split('\n\n')[0]}</p>
    <div className="at-sides" data-single={single || undefined}>
      <Tile side={d.a} label={single ? 'What the file says' : 'One file says'} suggested={d.suggested?.side === 'a'} reason={d.suggested?.side === 'a' ? d.suggested.reason : undefined} canEdit={canEdit && !single ? true : false} busy={busy} pickLabel={`Use ${d.a.text}`} onPick={() => onDecide(d, 'a', note)} onOpen={() => open(d.a)} />
      {d.b && <Tile side={d.b} label="Another says" suggested={d.suggested?.side === 'b'} reason={d.suggested?.side === 'b' ? d.suggested.reason : undefined} canEdit={canEdit} busy={busy} pickLabel={`Use ${d.b.text}`} onPick={() => onDecide(d, 'b', note)} onOpen={() => open(d.b!)} />}
    </div>
    {!d.suggested && d.b && <p className="at-reason">Footprint cannot tell which is current. Your call.</p>}
    {canEdit && <div className="at-actions">
      <input className="at-note" aria-label="Why? (optional)" placeholder="Why? (optional, saved with the decision)" value={note} maxLength={300} onChange={e => setNote(e.target.value)} />
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDecide(d, 'both', note)}>{single ? 'Fine as it is' : 'Both are fine'}</Button>
      <Link to="/app" search={{ workspace: askHref, ask: alertQuestion(d.alert.title, [d.a.source?.title, d.b?.source?.title].filter((x): x is string => !!x)), go: true }} className="site-link">Ask about this</Link>
    </div>}
  </article>
}

/** Home: only what a person has to decide, plus what Footprint already handled. */
export function AttentionView({ data, canEdit, busy, onDecide, onOpenSource, onUndoLink, lastVisit }: { data: Data; canEdit: boolean; busy: string; onDecide: (d: Decision, choice: Choice, note: string) => void; onOpenSource: (id: string, quote: string) => void; onUndoLink: (sourceId: string) => void; lastVisit: number | null }) {
  const [severity, setSeverity] = useState<'all' | typeof SEVERITIES[number]>('all')
  const [area, setArea] = useState('')
  const decisions = useMemo(() => buildDecisions(data.alerts, data.claims, data.sources, data.locations), [data])
  const areas = useMemo(() => [...new Set(decisions.flatMap(d => d.areas))].sort(), [decisions])
  const shown = decisions.filter(d => (severity === 'all' || d.alert.severity === severity) && (!area || d.areas.includes(area)))
  const counts = Object.fromEntries(SEVERITIES.map(s => [s, decisions.filter(d => d.alert.severity === s).length]))
  const since = lastVisit ? sinceSummary(lastVisit, data.alerts, data.changes, data.sources) : null
  const handled = handledForYou(data.changes, data.sources)
  const done = data.alerts.filter(a => a.status === 'resolved' || a.status === 'dismissed')
  return <>
    <p className="at-headline" role="status">{decisions.length === 0 ? 'Nothing needs your decision.' : `${decisions.length} ${decisions.length === 1 ? 'thing needs' : 'things need'} a decision${counts['high'] ? `, ${counts['high']} high risk` : ''}.`}</p>
    {since?.any && <p className="at-since">Since you were last here: {[since.filesChanged && `${since.filesChanged} file${since.filesChanged === 1 ? '' : 's'} changed`, since.linked && `${since.linked} linked to an earlier version`, since.newConflicts && `${since.newConflicts} new conflict${since.newConflicts === 1 ? '' : 's'}`, since.cleared && `${since.cleared} cleared`].filter(Boolean).join(', ')}.</p>}
    {decisions.length > 1 && <div className="at-filters" role="group" aria-label="Filter what needs attention">
      <Button size="sm" variant={severity === 'all' ? 'primary' : 'ghost'} aria-pressed={severity === 'all'} onClick={() => setSeverity('all')}>All ({decisions.length})</Button>
      {SEVERITIES.filter(s => counts[s]).map(s => <Button key={s} size="sm" variant={severity === s ? 'primary' : 'ghost'} aria-pressed={severity === s} onClick={() => setSeverity(s)}>{s[0]!.toUpperCase() + s.slice(1)} ({counts[s]})</Button>)}
      {areas.length > 1 && <select className="at-area" aria-label="Area" value={area} onChange={e => setArea(e.target.value)}><option value="">Every area</option>{areas.map(a => <option key={a} value={a}>{a}</option>)}</select>}
    </div>}
    {handled.length > 0 && <section className="at-handled" aria-label="Handled for you"><h2 className="font-heading text-h3">Handled for you</h2>
      <ul>{handled.map(({ change: c, undoable }) => <li key={c.id}><span><b>{c.source_title}</b> replaces {c.diff.replaces} <i>({when(c.created_at)}: {diffSummary(c.diff)}{c.diff.alerts_cleared.length ? `; ${c.diff.alerts_cleared.length} conflict${c.diff.alerts_cleared.length === 1 ? '' : 's'} cleared` : ''})</i></span>{canEdit && undoable && c.source_id && <button type="button" className="at-undo" onClick={() => onUndoLink(c.source_id!)}>Undo</button>}</li>)}</ul></section>}
    {shown.map(d => <DecisionCard key={d.alert.id} d={d} canEdit={canEdit} busy={busy === d.alert.id} onDecide={onDecide} onOpenSource={onOpenSource} askHref={data.workspaceId} />)}
    {decisions.length > 0 && shown.length === 0 && <p className="at-empty">Nothing matches this filter.</p>}
    {done.length > 0 && <details className="at-done"><summary>Decided ({done.length})</summary>
      <ul>{done.map(a => <li key={a.id}><b>{a.title}</b><span>{a.summary.includes('Decision (') ? a.summary.slice(a.summary.indexOf('Decision (')) : a.status === 'dismissed' ? 'Dismissed.' : 'Resolved.'}</span></li>)}</ul></details>}
  </>
}
