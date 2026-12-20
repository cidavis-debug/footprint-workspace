import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { queryOptions, useSuspenseQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/design-system/footprint-0a8b1a'
import { pageHead } from '@/components/page-head'
import { AppShell } from '@/components/app-shell'
import { AppSkeleton } from '@/components/app/loader'
import { useAuth } from '@/hooks/use-auth'
import { SourceChangeCard } from '@/components/source-change-card'
import { SourcePreview } from '@/components/source-preview'
import { RadarInsights } from '@/components/radar-insights'
import { SourceEvidenceDrawer } from '@/components/source-evidence-drawer'
import { AttentionView } from '@/components/attention'
import { DesignView } from '@/components/design-view'
import { AskBar } from '@/components/ask-bar'
import { truncationNotices } from '@/lib/truncation'
import { getRadar } from '@/lib/radar.functions'
import { supabase } from '@/integrations/supabase/client'
import { useWorkspaceAccess, withAccess } from '@/lib/sharing'
import { buildRadarReport, reportFileName, reportToHtml, reportToMarkdown } from '@/lib/radar-report'
import { buildDecisions, type Decision } from '@/lib/facts'
import { applyDecision, undoDecision, type Choice, type UndoToken } from '@/lib/decide'
import { undoRevision } from '@/lib/version-apply'
import { touchVisit } from '@/lib/last-visit'

const radarQuery = (userId: string, workspaceId?: string) => queryOptions({ queryKey: ['radar', userId, workspaceId], queryFn: () => getRadar({ data: { workspaceId } }) })
export const Route = createFileRoute('/_authenticated/radar')({
  validateSearch: (s: Record<string, unknown>): { workspace?: string; view?: 'design' } => ({ ...(typeof s['workspace'] === 'string' && /^[0-9a-f-]{36}$/i.test(s['workspace']) ? { workspace: s['workspace'] } : {}), ...(s['view'] === 'design' ? { view: 'design' as const } : {}) }),
  loaderDeps: ({ search }) => ({ workspace: search.workspace }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(radarQuery(context.radarUserId, deps.workspace)),
  head: () => pageHead('Needs attention — Footprint AI', 'See what your team has to decide, what changed, and the current value of every design fact, with the file each comes from.'),
  pendingComponent: () => <AppSkeleton view="radar" label="Opening your workspace…" />,
  errorComponent: ({ error, reset }) => <main className="site-width"><h1 className="font-heading text-h1">This page could not open</h1><p role="alert">{error instanceof Error ? error.message : 'Could not load this page.'}</p><Button variant="quiet" onClick={reset}>Try again</Button><Link to="/app" className="site-link">Return to chat</Link></main>,
  component: Radar,
})

function Radar() {
  const { workspace, view } = Route.useSearch()
  const { radarUserId } = Route.useRouteContext()
  const { data } = useSuspenseQuery(radarQuery(radarUserId, workspace))
  const navigate = Route.useNavigate()
  const goto = useNavigate()
  const queryClient = useQueryClient()
  const [sourceId, setSourceId] = useState<string | null>(null)
  const [sourceQuote, setSourceQuote] = useState<{ quote: string; location: string | null } | null>(null)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [previewHighlight, setPreviewHighlight] = useState<string | null>(null)
  const openSource = (id: string, quote: string) => { setSourceQuote({ quote, location: data.locations[data.claims.find(c => c.source_id === id && c.evidence_excerpt === quote)?.id ?? ''] ?? null }); setSourceId(id) }
  const openPreview = (id: string, h: string | null = null) => { setSourceId(null); setPreviewHighlight(h); setPreviewId(id) }
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [undo, setUndo] = useState<{ label: string; run: () => Promise<void> } | null>(null)
  useEffect(() => { if (!undo) return; const h = window.setTimeout(() => setUndo(null), 15000); return () => window.clearTimeout(h) }, [undo])

  // The previous visit is read once per workspace; reading it also records this one.
  const [lastVisit, setLastVisit] = useState<number | null>(null)
  useEffect(() => { setLastVisit(touchVisit(data.workspaceId)) }, [data.workspaceId])

  const { user, signOut } = useAuth()
  const { access } = useWorkspaceAccess(user && !user.is_anonymous ? user.id : null, data.workspaces.map(w => w.id))
  const canEdit = access?.get(data.workspaceId)?.role !== 'viewer'
  const waiting = useMemo(() => buildDecisions(data.alerts, data.claims, data.sources).length, [data])
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['radar'] })

  const decide = async (d: Decision, choice: Choice, note: string) => {
    setBusy(d.alert.id); setError('')
    try {
      const token: UndoToken = await applyDecision(supabase, d, choice, note)
      const label = choice === 'both' ? 'Closed: both are fine.' : `Decided: use ${(choice === 'a' ? d.a : d.b!).text}.`
      setUndo({ label, run: async () => { await undoDecision(supabase, token); await refresh() } })
      await refresh()
    } catch { setError('Could not save that decision. Nothing was changed. Please try again.') }
    finally { setBusy('') }
  }
  const unlink = async (id: string) => {
    setError('')
    try { await undoRevision(supabase, id); await refresh(); setUndo({ label: 'Unlinked. Open Files and run a check on the newer file to bring its conflicts back.', run: async () => {} }) }
    catch { setError('Could not unlink these files. Please try again.') }
  }

  const makeReport = () => buildRadarReport({ workspace: data.workspaces.find(w => w.id === data.workspaceId)?.name ?? 'Workspace', filter: 'All', alerts: data.alerts.filter(a => a.status === 'open' || a.status === 'reviewed'), claims: data.claims, sources: data.sources, changes: data.changes, locations: data.locations })
  const downloadReport = () => {
    const report = makeReport()
    const url = URL.createObjectURL(new Blob([reportToMarkdown(report)], { type: 'text/markdown;charset=utf-8' }))
    const a = document.createElement('a'); a.href = url; a.download = reportFileName(report, 'md'); document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
  const printReport = () => {
    const url = URL.createObjectURL(new Blob([reportToHtml(makeReport())], { type: 'text/html;charset=utf-8' }))
    if (!window.open(url, '_blank')) setError('Your browser blocked the report window. Allow pop-ups for this site and try again.')
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
  const limited = data.sources.flatMap(s => { const notices = truncationNotices(s.metadata); return notices.length ? [{ id: s.id, title: s.title, notices }] : [] })
  const design = view === 'design'
  const ask = (q: string) => void goto({ to: '/app', search: { workspace: data.workspaceId, ask: q, go: true } })

  return <AppShell workspaces={withAccess(data.workspaces, access)} value={data.workspaceId} onChange={id => { setSourceId(null); setPreviewId(null); void navigate({ search: { workspace: id, ...(design ? { view: 'design' as const } : {}) } }) }} mode={design ? 'design' : 'radar'} attention={waiting} email={user?.email ?? null} onSignOut={signOut}><main className="radar-shell">
    <section className="radar-main">
      <p className="section-kicker">{design ? 'Current design' : 'Needs attention'}</p>
      <h1 className="font-heading text-h1">{design ? 'What your files say now' : 'What needs a decision'}</h1>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {design
        ? <DesignView data={data} onOpenSource={openSource} onDecide={() => void navigate({ search: { workspace: data.workspaceId } })} />
        : <AttentionView data={data} canEdit={canEdit} busy={busy} onDecide={(d, c, n) => void decide(d, c, n)} onOpenSource={openSource} onUndoLink={id => void unlink(id)} lastVisit={lastVisit} />}
      <details className="at-details">
        <summary>Details, history and reports</summary>
        <div className="radar-export" role="group" aria-label="Export report">
          <Button size="sm" variant="quiet" disabled={waiting === 0} onClick={downloadReport}>Download report (.md)</Button>
          <Button size="sm" variant="quiet" disabled={waiting === 0} onClick={printReport}>Print / save as PDF</Button>
        </div>
        {limited.length > 0 && <section className="radar-limited" aria-label="Sources with limited analysis" role="note">
          <h2 className="font-heading text-h2">Files we could only partly check</h2>
          {limited.map(l => <p key={l.id} className="text-muted-foreground"><strong>{l.title}:</strong> {l.notices.join(' ')}</p>)}
        </section>}
        {data.changes.length > 0 && <section className="radar-changes" aria-label="Recent source changes">
          <h2 className="font-heading text-h2">Recent source changes</h2>
          {data.changes.slice(0, 5).map(c => <SourceChangeCard key={c.id} change={c} />)}
        </section>}
        <RadarInsights alerts={data.alerts} claims={data.claims} sources={data.sources} changes={data.changes} onOpenSource={id => openPreview(id)} />
      </details>
    </section>
    <AskBar onAsk={ask} />
    {undo && <p className="at-toast" role="status"><span>{undo.label}</span>{(u => u.label.startsWith('Unlinked') ? null : <button type="button" onClick={() => void u.run().then(() => setUndo(null)).catch(() => setError('Could not undo that.'))}>Undo</button>)(undo)}<button type="button" aria-label="Dismiss" onClick={() => setUndo(null)}>×</button></p>}
    <SourceEvidenceDrawer source={data.sources.find(s => s.id === sourceId) ?? null} claims={data.claims.filter(c => c.source_id === sourceId)} quote={sourceQuote?.quote} location={sourceQuote?.location ?? null} onViewFull={openPreview} onClose={() => setSourceId(null)} />
    <SourcePreview sourceId={previewId} highlight={previewHighlight} onClose={() => { setPreviewId(null); setPreviewHighlight(null) }} />
  </main></AppShell>
}
