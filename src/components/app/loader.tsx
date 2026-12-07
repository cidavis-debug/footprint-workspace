/** Loading states in the app's own materials: slate, brushed steel, glass and the footprint mark. Presentational only. */
import { useRouterState } from '@tanstack/react-router'
import './loader.css'

function Footmark() {
  return <span className="fl-mark" aria-hidden="true"><img src="/footprint-logo.png" alt="" width={24} height={51} draggable={false} /></span>
}

/** A thin orange line in a steel track. With `value` it fills; without, it sweeps. */
export function SteelBar({ value, max = 1, label }: { value?: number; max?: number; label?: string }) {
  if (value === undefined) return <span className="fl-bar" data-sweep="true" aria-hidden="true"><i /></span>
  return <span className="fl-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}><i style={{ width: `${Math.round(value / Math.max(max, 1) * 100)}%` }} /></span>
}

/** Shimmering lines in the shape of the text that is on its way. */
export function Lines({ widths = ['92%', '78%', '56%'] }: { widths?: string[] }) {
  return <span className="fl-lines" aria-hidden="true">{widths.map((w, i) => <i key={i} style={{ width: w, animationDelay: `${i * 0.12}s` }} />)}</span>
}

/** Placeholder rows for a list: an icon square and a name, like a source or a workspace. */
export function Rows({ count, label, icon = true }: { count: number; label: string; icon?: boolean }) {
  return <div className="fl-rows" role="status">
    <span className="fl-sr">{label}</span>
    {Array.from({ length: count }, (_, i) => <span key={i} className="fl-row" aria-hidden="true" style={{ animationDelay: `${i * 0.09}s` }}>
      {icon && <b />}<i style={{ width: `${[72, 58, 84, 64, 76, 52][i % 6]}%` }} />
    </span>)}
  </div>
}

/** The centred card used while something is being prepared. */
export function LoaderCard({ kicker, title, children }: { kicker: string; title: string; children?: React.ReactNode }) {
  return <div className="fl-card">
    <Footmark />
    <p className="fl-kicker">{kicker}</p>
    <h1 className="fl-title">{title}</h1>
    {children}
  </div>
}

export function LoaderScreen({ children }: { children: React.ReactNode }) {
  return <main className="fl-screen">{children}</main>
}

/** Whole-page wait shaped like the app: header, side panels and the content that is coming. */
export function AppSkeleton({ view = 'ask', label }: { view?: 'ask' | 'radar' | 'page'; label: string }) {
  if (view === 'page') return <LoaderScreen><div role="status"><LoaderCard kicker="Footprint AI" title={label}><SteelBar /></LoaderCard></div></LoaderScreen>
  return <main className="fl-app" data-view={view}>
    <div className="fl-top" aria-hidden="true"><span className="fl-brand"><img src="/footprint-logo.png" alt="" width={14} height={30} />Footprint AI</span><span className="fl-modes"><i data-on={view === 'ask'} /><i data-on={view === 'radar'} /></span><span /></div>
    <div className="fl-panel fl-left" aria-hidden="true"><span className="fl-head" />{[68, 84, 56, 72].map((w, i) => <span key={i} className="fl-row"><i style={{ width: `${w}%` }} /></span>)}</div>
    <div className="fl-center">
      <div role="status"><LoaderCard kicker={view === 'radar' ? 'Engineering Change Radar' : 'Ask mode'} title={label}><SteelBar /></LoaderCard></div>
      {view === 'radar' && <div className="fl-alerts" aria-hidden="true">{[0, 1].map(i => <span key={i} className="fl-alert"><Lines widths={['22%', '70%', '94%', '82%']} /></span>)}</div>}
    </div>
    {view === 'ask' && <div className="fl-panel fl-right" aria-hidden="true"><span className="fl-head" />{[80, 62, 74, 55, 68].map((w, i) => <span key={i} className="fl-row"><b /><i style={{ width: `${w}%` }} /></span>)}</div>}
  </main>
}

/** The router's wait while a page is still being checked or fetched: shaped like the page being opened. */
export function RoutePending() {
  const path = useRouterState({ select: s => s.location.pathname })
  if (path.startsWith('/radar')) return <AppSkeleton view="radar" label="Opening Radar…" />
  if (path.startsWith('/app')) return <AppSkeleton label="Opening your workspace…" />
  return <AppSkeleton view="page" label="One moment…" />
}
