import { Link } from '@tanstack/react-router'
import { ChevronLeft, ChevronRight, ListChecks, MessageSquare, Plus, Radar } from 'lucide-react'
import { SettingsDialog, type SettingsTab } from '@/components/settings-dialog'
import { initialsOf, shownName, useSettings } from '@/lib/settings'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Mark } from '@/components/landing/shared'
import { entryReady } from '@/components/app/entry'
import { WorkspacePicker, type WorkspaceNode } from '@/components/workspace-picker'
import { WorkspaceTree } from '@/components/workspace-tree'
import { LoaderCard, LoaderScreen, Rows, SteelBar } from '@/components/app/loader'
import { DemoOverlay, DemoTab } from '@/components/demo-tour'
import { useAuth } from '@/hooks/use-auth'
import { discardDemoData } from '@/lib/demo-start'
import { clearDemo } from '@/lib/demo-state'
import './app/app.css'
import './materials.css'
import './settings.css'

type Props = {
  workspaces: WorkspaceNode[]
  value: string
  onChange: (id: string) => void
  onCreate?: (name: string, parentId: string | null) => Promise<void>
  onDelete?: (id: string) => Promise<void>
  onRename?: (id: string, name: string) => Promise<void>
  busy?: boolean
  /** True while the workspace list is still being fetched. */
  loading?: boolean
  mode: 'ask' | 'radar' | 'design'
  /** Conflicts waiting for a decision, shown beside "Needs attention". */
  attention?: number
  email?: string | null
  onSources?: () => void
  onSignOut?: () => void
  /** Optional right-hand panel (Sources on /app). Radar passes none. */
  right?: ReactNode
  rightOpen?: boolean
  onRightClose?: () => void
  /** Desktop collapse state for the right panel (owned by the page so actions can re-expand it). */
  rightCollapsed?: boolean
  onToggleRight?: () => void
  children: ReactNode
}

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(false)
  useEffect(() => {
    const m = window.matchMedia(query)
    const on = () => setMatches(m.matches)
    on(); m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return matches
}

/** Authenticated frame: workspaces (glass, left), centre canvas, optional right panel, slate Ask/Radar switcher on top. Both side panels collapse from tabs on the screen edges. */
/** What the previous page looked like, so moving between pages feels like one app: the frame stays still and only the orange pill slides. */
let shellSeen = false
let lastMode: Props['mode'] | null = null

export function AppShell({ workspaces, value, onChange, onCreate, onDelete, onRename, busy, loading, mode, email, onSources, onSignOut, attention, right, rightOpen, onRightClose, rightCollapsed, onToggleRight, children }: Props) {
  const [leftCollapsed, setLeftCollapsed] = useState(() => { try { return localStorage.getItem('fp-left-collapsed') === '1' } catch { return false } })
  const toggleLeft = () => setLeftCollapsed(c => { const n = !c; try { localStorage.setItem('fp-left-collapsed', n ? '1' : '0') } catch { /* ignore */ } return n })
  const [adding, setAdding] = useState(false)
  // The pill starts where it was on the last page and slides to where it belongs now. Everything else stays put.
  const [pill, setPill] = useState<Props['mode']>(lastMode ?? mode)
  const entered = useRef(shellSeen).current
  useEffect(() => { shellSeen = true; lastMode = mode; const h = window.setTimeout(() => setPill(mode), 30); return () => window.clearTimeout(h) }, [mode])
  const [menuOpen, setMenuOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null)
  const profileRef = useRef<HTMLDivElement>(null)
  const [name, setName] = useState('')
  const railRef = useRef<HTMLElement>(null)
  const wide = useMediaQuery('(min-width: 1181px)')
  const search = value ? { workspace: value } : {}
  // Anonymous sessions only come from /demo.
  const { user, signOut } = useAuth()
  const demoUser = user?.is_anonymous ? user.id : null
  // A full page load drops every piece of demo state, including cached queries.
  const [exiting, setExiting] = useState(false)
  const exitDemo = async () => {
    setExiting(true) // show the loading screen at once; cleanup takes a moment
    try { await discardDemoData(); await signOut() } finally { clearDemo(); window.location.assign('/') }
  }
  // Wide screens collapse the Sources panel in place; narrower ones slide it over the page.
  const sourcesExpanded = wide ? !rightCollapsed : !!rightOpen
  const toggleSources = () => (wide && onToggleRight ? onToggleRight() : onSources?.())

  useEffect(() => { entryReady() }, [])
  useEffect(() => {
    if (!adding) return
    const onDoc = (e: MouseEvent) => { if (railRef.current && !railRef.current.contains(e.target as Node)) setAdding(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setAdding(false) }
    document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [adding])

  const createTop = async () => {
    const n = name.trim()
    if (!n || !onCreate) return
    await onCreate(n, null); setName(''); setAdding(false)
  }
  const [prefs] = useSettings(user?.id)
  const initials = initialsOf(prefs, email)
  useEffect(() => {
    if (!menuOpen) return
    const onDoc = (e: MouseEvent) => { if (profileRef.current && !profileRef.current.contains(e.target as Node)) setMenuOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [menuOpen])

  if (exiting) return <LoaderScreen><div role="status"><LoaderCard kicker="Demo" title="Leaving the demo…"><p className="fl-detail">Clearing the sample project.</p><SteelBar /></LoaderCard></div></LoaderScreen>

  return <div className={`ax ${right ? '' : 'ax-no-right'}`} data-mode={mode === 'design' ? 'radar' : mode} data-lc={leftCollapsed} data-rc={!!rightCollapsed} data-demo={!!demoUser} data-entered={entered || undefined}>
    <div className="ax-glow" aria-hidden="true" />
    <header className="ax-top">
      <div className="ax-brandrow"><Link to="/" className="ax-brand" aria-label="Footprint AI home"><Mark size={18} /><span>Footprint AI</span></Link></div>
      <nav className="ax-modes" data-mode={pill} aria-label="Where to go">
        <i className="ax-modes-thumb" aria-hidden="true" />
        <Link to="/radar" search={search} preload="intent" className="ax-mode" data-active={mode === 'radar'} aria-current={mode === 'radar' ? 'page' : undefined}><Radar size={16} aria-hidden="true" /> Needs attention{!!attention && <b className="ax-badge" aria-label={`${attention} waiting`}>{attention}</b>}</Link>
        <Link to="/app" search={search} className="ax-mode" data-active={mode === 'ask'} aria-current={mode === 'ask' ? 'page' : undefined}><MessageSquare size={16} aria-hidden="true" /> Ask</Link>
        <Link to="/radar" search={{ ...search, view: 'design' }} preload="intent" className="ax-mode" data-active={mode === 'design'} aria-current={mode === 'design' ? 'page' : undefined}><ListChecks size={16} aria-hidden="true" /> Current design</Link>
      </nav>
      <div className="ax-account">
        <div className="ax-mobile-ws"><WorkspacePicker workspaces={workspaces} value={value} onChange={onChange} {...(onCreate ? { onCreate } : {})} {...(onDelete ? { onDelete } : {})} {...(busy !== undefined ? { busy } : {})} /></div>
        {email && user && !demoUser && <div className="ax-profile" ref={profileRef}>
          <button type="button" className="ax-profile-btn" aria-haspopup="menu" aria-expanded={menuOpen} aria-label="Open my account menu" title={email} onClick={() => setMenuOpen(o => !o)}>
            <span className="ax-avatar" aria-hidden="true">{initials}</span><span className="ax-email">{shownName(prefs, email)}</span>
          </button>
          {menuOpen && <div className="ax-menu-pop" role="menu">
            <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setSettingsTab('profile') }}>Settings</button>
            <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setSettingsTab('apps') }}>Connected apps</button>
            {onSignOut && <><hr /><button type="button" role="menuitem" onClick={onSignOut}>Log out</button></>}
          </div>}
        </div>}
        {email && (!user || demoUser) && <><span className="ax-avatar" title={email} aria-hidden="true">{initials}</span><span className="ax-email">{email}</span></>}
        {demoUser
          ? <><DemoTab userId={demoUser} /><button type="button" className="ax-signout" onClick={() => void exitDemo()}>Exit demo</button></>
          : onSignOut && <button type="button" className="ax-signout" onClick={onSignOut}>Log out</button>}
      </div>
    </header>

    <nav ref={railRef} id="ax-left" className="ax-glass ax-left" aria-label="Workspaces" inert={leftCollapsed || undefined}>
      <div className="ax-panel-head"><h2>Workspaces</h2>{onCreate && <button type="button" className="ax-iconbtn" aria-label="Add workspace" aria-expanded={adding} onClick={() => { setName(''); setAdding(a => !a) }}><Plus size={16} aria-hidden="true" /></button>}</div>
      {adding && <form className="ax-newform" onSubmit={e => { e.preventDefault(); void createTop() }}>
        <input aria-label="New workspace name" placeholder="New workspace…" value={name} onChange={e => setName(e.target.value)} autoFocus />
        <button type="submit" disabled={busy || !name.trim()} aria-label="Create workspace"><Plus size={15} aria-hidden="true" /></button>
      </form>}
      <WorkspaceTree workspaces={workspaces} value={value} onChange={onChange} {...(onRename ? { onRename } : {})} {...(onCreate ? { onCreate } : {})} {...(onDelete ? { onDelete } : {})} {...(busy !== undefined ? { busy } : {})} />
      {workspaces.length === 0 && (loading
        ? <Rows count={4} icon={false} label="Loading workspaces…" />
        : <p className="ax-empty">Create a workspace to bring your team’s files together.</p>)}
    </nav>

    <div className="ax-center">{children}</div>

    {right && <>
      <div className="ax-scrim" data-open={!!rightOpen} onClick={onRightClose} aria-hidden="true" />
      <div className="ax-right" data-open={!!rightOpen} inert={rightCollapsed || undefined}>{right}</div>
    </>}

    <button type="button" className="ax-edge-tab" data-side="left" data-open={!leftCollapsed} aria-controls="ax-left" aria-expanded={!leftCollapsed} aria-label={leftCollapsed ? 'Show workspaces' : 'Hide workspaces'} title={leftCollapsed ? 'Show workspaces' : 'Hide workspaces'} onClick={toggleLeft}><ChevronLeft size={15} aria-hidden="true" /></button>
    {right && onSources && <button type="button" className="ax-edge-tab" data-side="right" data-open={sourcesExpanded} aria-expanded={sourcesExpanded} aria-label={sourcesExpanded ? 'Hide sources' : 'Show sources'} title={sourcesExpanded ? 'Hide sources' : 'Show sources'} onClick={toggleSources}><ChevronRight size={15} aria-hidden="true" /></button>}
    {demoUser && <DemoOverlay userId={demoUser} />}
    {settingsTab && user && <SettingsDialog userId={user.id} email={email ?? null} workspaces={workspaces} workspaceId={value} initialTab={settingsTab} {...(onSignOut ? { onSignOut } : {})} onClose={() => setSettingsTab(null)} />}
  </div>
}
