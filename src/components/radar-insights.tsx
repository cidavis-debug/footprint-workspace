import { useMemo } from 'react'
import type { EngineeringAlert, EngineeringClaim, EngineeringSource } from '@/lib/engineering-data'
import { buildSourceRegister, buildTrend } from '@/lib/radar-insights'

const fmt = (iso: string | null) => iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Not recorded'
const dayLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

type Props = { alerts: EngineeringAlert[]; claims: EngineeringClaim[]; sources: EngineeringSource[]; changes: { source_id: string | null; version_to: number; created_at: string }[]; onOpenSource: (id: string) => void }

/** Radar "Over time" counts and the "Sources and currency" register. Both are derived from data Radar already loaded. */
export function RadarInsights({ alerts, claims, sources, changes, onOpenSource }: Props) {
  const trend = useMemo(() => buildTrend(alerts, changes), [alerts, changes])
  const register = useMemo(() => buildSourceRegister(sources, claims, alerts, changes), [sources, claims, alerts, changes])
  if (alerts.length === 0 && sources.length === 0) return null
  const peak = Math.max(1, ...trend.days.map(d => d.total))
  return <>
    <section className="radar-insight" aria-label="Over time">
      <details open><summary className="radar-insight-sum"><h2 className="font-heading text-h2">Over time</h2></summary>
      <div className="radar-kpis">
        <p><b>{trend.total}</b><span>conflicts raised</span></p>
        <p><b>{trend.open}</b><span>need a decision</span></p>
        <p><b>{trend.resolved}</b><span>resolved</span></p>
        <p><b>{trend.dismissed}</b><span>dismissed</span></p>
        <p><b>{trend.revisions}</b><span>source revisions</span></p>
      </div>
      {trend.days.length > 1 && <>
        <div className="radar-bars" role="img" aria-label={`Conflicts raised per day: ${trend.days.map(d => `${dayLabel(d.day)} ${d.total}`).join(', ')}`}>
          {trend.days.slice(-14).map(d => <div key={d.day} className="radar-bar">
            <div className="radar-bar-stack" style={{ height: `${Math.round((d.total / peak) * 100)}%` }}>
              {d.open > 0 && <i className="is-open" style={{ flex: d.open }} />}
              {d.resolved > 0 && <i className="is-resolved" style={{ flex: d.resolved }} />}
              {d.dismissed > 0 && <i className="is-dismissed" style={{ flex: d.dismissed }} />}
            </div>
            <span className="lp-mono">{dayLabel(d.day)}</span>
          </div>)}
        </div>
        <p className="text-sm text-muted-foreground">Each bar is a day conflicts were raised, coloured by their current status: open, resolved, dismissed. Resolution dates are not recorded yet.</p>
      </>}
      </details>
    </section>
    {register.length > 0 && <section className="radar-insight" aria-label="Sources and currency">
      <details open><summary className="radar-insight-sum"><h2 className="font-heading text-h2">Which files are up to date</h2></summary>
      <p className="text-sm text-muted-foreground">Where each fact comes from, which version we have, and where an older file is part of an open conflict.</p>
      <div className="radar-register" role="table" aria-label="Sources and currency">
        <div className="radar-register-row radar-register-head lp-mono" role="row"><span role="columnheader">Source</span><span role="columnheader">Version</span><span role="columnheader">Last updated</span><span role="columnheader">Open conflicts</span></div>
        {register.map(r => <div key={r.id} className="radar-register-row" role="row">
          <span role="cell"><button type="button" className="site-link" onClick={() => onOpenSource(r.id)}>{r.title}</button></span>
          <span role="cell">v{r.version}</span>
          <span role="cell">{fmt(r.updatedAt)}</span>
          <span role="cell">{r.replacedBy ? <i>Replaced by {r.replacedBy}</i> : <>{r.openConflicts === 0 ? 'None' : r.openConflicts}{r.likelyOutOfDate > 0 && <b className="radar-stale"> · likely out of date in {r.likelyOutOfDate}</b>}</>}</span>
        </div>)}
      </div>
      </details>
    </section>}
  </>
}
