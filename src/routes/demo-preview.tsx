import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { SiteLayout } from '@/components/site-layout'
import { pageHead } from '@/components/page-head'
import { DEMO_ALERTS, DEMO_SOURCES, DEMO_WORKSPACE_NAME, type DemoClaim } from '@/lib/demo-seed'

export const Route = createFileRoute('/demo-preview')({
  ssr: false,
  head: () => pageHead('Demo preview — Footprint AI', 'A read-only look at the sample Atlas Rover project, built into the page.'),
  component: DemoPreview,
})

const claimsByKey = new Map<string, { claim: DemoClaim; file: string }>(
  DEMO_SOURCES.flatMap(s => s.claims.map(claim => [claim.key, { claim, file: s.file }] as const)),
)
const show = (c: DemoClaim) => `${c.value}${c.unit ? ` ${c.unit}` : ''}`

/**
 * Read-only copy of the sample project, rendered from the bundled snapshot in demo-seed.ts. It needs no network, so it
 * is where /demo lands if the live sample cannot be set up. The claims and alerts are the same hand-curated analysis
 * the live demo loads; nothing here is detected live, and nothing is saved.
 */
function DemoPreview() {
  const [tab, setTab] = useState<'radar' | 'files'>('radar')
  return <SiteLayout><main className="site-width"><section className="simple-page">
    <p className="section-kicker">Demo preview</p>
    <h1>{DEMO_WORKSPACE_NAME}</h1>
    <p role="status">This is the built-in preview of the sample project: a fictional rover team’s ten files, what Footprint AI pulled out of them, and the six alerts it raised. It is read-only and nothing is saved. Asking questions and uploading files need the live demo.</p>
    <div className="flex flex-wrap gap-3 mt-4 mb-6">
      <a className="site-link" href="/demo">Start the live demo</a>
      <Link to="/login" className="site-link">Log in or sign up</Link>
    </div>
    <div role="tablist" aria-label="Preview sections" className="flex gap-3 mb-4">
      {(['radar', 'files'] as const).map(t => <button key={t} role="tab" aria-selected={tab === t} className="site-link" style={{ fontWeight: tab === t ? 600 : 400 }} onClick={() => setTab(t)}>
        {t === 'radar' ? `Radar (${DEMO_ALERTS.length} alerts)` : `Files (${DEMO_SOURCES.length})`}
      </button>)}
    </div>
    {tab === 'radar' && <ul className="grid gap-4" aria-label="Alerts">
      {DEMO_ALERTS.map(a => {
        const n = claimsByKey.get(a.new_claim), r = a.related_claim ? claimsByKey.get(a.related_claim) : undefined
        return <li key={a.title}>
          <h2 className="text-lg">{a.title}</h2>
          <p className="text-muted-foreground">{a.severity} severity · {a.alert_type.replace(/_/g, ' ')} · {a.affected_systems.join(', ')}</p>
          <p>{a.summary}</p>
          {n && r && <p className="text-muted-foreground">{r.file}: {show(r.claim)} · {n.file}: {show(n.claim)}</p>}
        </li>
      })}
    </ul>}
    {tab === 'files' && <ul className="grid gap-4" aria-label="Files">
      {DEMO_SOURCES.map(s => <li key={s.file}>
        <h2 className="text-lg">{s.file}</h2>
        <p>{s.summary}</p>
        <details className="text-muted-foreground"><summary>{s.claims.length} extracted claims</summary>
          <ul>{s.claims.map(c => <li key={c.key}>{c.subject}, {c.attribute}: <strong>{show(c)}</strong> ({c.status}). “{c.evidence_excerpt}”</li>)}</ul>
        </details>
      </li>)}
    </ul>}
  </section></main></SiteLayout>
}
