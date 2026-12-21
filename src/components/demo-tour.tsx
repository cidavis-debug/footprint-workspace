/** Demo-only chrome: the "nothing is saved" banner and the guided walkthrough. Presentational apart from navigation. */
import { useNavigate } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { SteelBar } from '@/components/app/loader'
import { placeCard, type Rect } from '@/lib/demo-place'
import { DEMO_BRANCHES, DEMO_QUESTION, DEMO_VOLTAGE_ALERT_TITLE } from '@/lib/demo-seed'
import { updateDemo, useDemoState, type DemoState, type DemoUpload } from '@/lib/demo-state'
import './demo.css'

type StepId = 'sources' | 'workspaces' | 'radar' | 'evidence' | 'ask' | 'updates' | 'explore'
/** `target` lists selectors in order of preference; the first one that is actually visible gets the spotlight. */
type Step = { id: StepId; title: string; body: string; target?: string[]; next?: string }

export const DEMO_STEPS: Step[] = [
  { id: 'sources', title: 'Files', body: 'Ten files from a fictional rover team: specs, slides, a parts list, notes and email.', target: ['.ax-sources'] },
  { id: 'workspaces', title: 'Workspaces', body: 'Split a project into sub-workspaces, up to three levels deep. Each has its own files, questions and conflicts, so answers stay on that part. Use + beside a workspace to add one.', target: ['.ax-picker-panel', '.ax-left', '.ax-mobile-ws'] },
  { id: 'radar', title: 'Needs attention', body: 'Needs attention lists 6 places where the files may disagree. (This sample was analyzed ahead of time.)', target: ['.ax-modes a[href^="/radar"]'], next: 'Open Needs attention' },
  { id: 'evidence', title: 'Evidence', body: 'The spec says 24 V. The design review says 12 V. Decisions get lost between decks, specs and tickets. Footprint shows both sources side by side. Pick the one that’s right, or open either file to read it in context.', target: [`article[aria-label="${DEMO_VOLTAGE_ALERT_TITLE}"]`] },
  { id: 'ask', title: 'Ask', body: 'The question is typed for you. Press Send in the chat for a live answer, then click a citation to check it. Next continues the tour without sending.', target: ['.ax-composer'] },
  { id: 'updates', title: 'Updates', body: 'A revised spec arrives with the same file name. Upload it and Footprint re-analyzes it live and lists what changed on Needs attention.' },
  { id: 'explore', title: 'Explore', body: 'That’s the tour. Try anything you like; nothing here is saved. You can replay the tour from the Demo tab at the top.', next: 'Finish' },
]

const UPLOAD_TEXT: Record<DemoUpload, string> = {
  idle: '',
  requested: 'Starting the upload…',
  uploading: 'Uploading the revised spec…',
  analyzing: 'Analyzing live. This can take a minute.',
  done: 'Done. Open Needs attention, then “Details, history and reports” for “Recent source changes”.',
  failed: 'The live upload or analysis did not finish. If the spec was replaced, you can retry with Reanalyze in its menu under Sources. The rest of the demo still works.',
}

const visibleTarget = (selectors: string[]) => selectors.map(s => document.querySelector(s)).find(el => { const r = el?.getBoundingClientRect(); return !!r && r.width > 0 && r.height > 0 }) ?? null

/** Tracks the target's position (it may appear later, scroll, or resize) and prepares it once it shows up. */
function useSpotlight(selectors: string[] | undefined) {
  const [rect, setRect] = useState<Rect | null>(null)
  useEffect(() => {
    setRect(null)
    if (!selectors) return
    let prepared: Element | null = null
    const measure = () => {
      // The evidence card must be opened before it has its full size.
      const first = document.querySelector(selectors[0]!)
      const el = visibleTarget(selectors) ?? first
      if (!el) { setRect(null); return }
      if (prepared !== el) {
        prepared = el
        const details = el.querySelector(':scope > details')
        if (details) (details as HTMLDetailsElement).open = true
        el.scrollIntoView?.({ block: el.matches('article') ? 'start' : 'nearest' })
      }
      const r = el.getBoundingClientRect()
      const next = r.width && r.height ? { top: r.top, left: r.left, width: r.width, height: r.height } : null
      setRect(prev => JSON.stringify(prev) === JSON.stringify(next) ? prev : next)
    }
    measure()
    const timer = setInterval(measure, 250)
    return () => clearInterval(timer)
  }, [selectors])
  return rect
}

/** Escape closes the tour, unless something else on the page is open and should take the key first. */
function useEscapeToClose() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (document.querySelector('[aria-modal="true"], [role="dialog"]:not(.demo-card), [role="menu"], .ax-picker-panel, .ax-newform, .demo-pop')) return
      updateDemo({ tourOpen: false })
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
}

function useStepNavigation(demo: DemoState) {
  const navigate = useNavigate()
  const workspace = demo.workspaceId
  return (index: number) => {
    const id = DEMO_STEPS[index]!.id
    // Every step is about the main project, even if the visitor wandered into a sub-workspace.
    updateDemo({ step: index, goto: workspace })
    if (id === 'sources') void navigate({ to: '/app', search: { workspace, sources: true } })
    else if (id === 'workspaces' || id === 'updates') void navigate({ to: '/app', search: { workspace } })
    else if (id === 'evidence') void navigate({ to: '/radar', search: { workspace } })
    else if (id === 'ask') void navigate({ to: '/app', search: { workspace, ask: DEMO_QUESTION } })
  }
}

function Tour({ demo }: { demo: DemoState }) {
  const index = Math.min(Math.max(demo.step, 0), DEMO_STEPS.length - 1)
  const step = DEMO_STEPS[index]!
  const go = useStepNavigation(demo)
  const navigate = useNavigate()
  const rect = useSpotlight(step.target)
  useEscapeToClose()
  const card = useRef<HTMLElement>(null)
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  useLayoutEffect(() => {
    const el = card.current
    if (!el) return
    const place = () => {
      const next = placeCard(rect, { width: el.offsetWidth, height: el.offsetHeight }, { width: window.innerWidth, height: window.innerHeight })
      setPosition(prev => prev && prev.top === next.top && prev.left === next.left ? prev : next)
    }
    place()
    window.addEventListener('resize', place)
    // The card's own height changes with the upload status text.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    observer?.observe(el)
    return () => { window.removeEventListener('resize', place); observer?.disconnect() }
  }, [rect, index])
  const openWorkspace = (id: string) => {
    updateDemo({ goto: id })
    void navigate({ to: '/app', search: { workspace: demo.workspaceId } })
  }
  const last = index === DEMO_STEPS.length - 1
  const busy = demo.upload === 'requested' || demo.upload === 'uploading' || demo.upload === 'analyzing'
  const upload = () => {
    updateDemo({ upload: 'requested', goto: demo.workspaceId })
    void navigate({ to: '/app', search: { workspace: demo.workspaceId } })
  }

  return <>
    {rect && <div className="demo-spot" aria-hidden="true" style={{ top: rect.top - 6, left: rect.left - 6, width: rect.width + 12, height: rect.height + 12 }} />}
    <section ref={card} className="demo-card" style={position ?? undefined} role="dialog" aria-label="Demo walkthrough">
      <p className="demo-kicker">Step {index + 1} of {DEMO_STEPS.length}</p>
      <h2>{step.title}</h2>
      <p>{step.body}</p>
      {step.id === 'workspaces' && demo.branchId && <>
        <p className="demo-note">Here the main workspace holds all 10 files; sub-workspaces hold copies of a few. Asking in the main one does not search them.</p>
        <div className="demo-choices">
          <button type="button" className="demo-secondary" onClick={() => openWorkspace(demo.branchId!)}>Open {DEMO_BRANCHES[0]!.name}</button>
          <button type="button" className="demo-secondary" onClick={() => openWorkspace(demo.workspaceId)}>Back to the main one</button>
        </div>
      </>}
      {step.id === 'updates' && <>
        <button type="button" className="demo-primary" disabled={busy || demo.upload === 'done'} onClick={upload}>Upload the revised spec</button>
        {demo.upload !== 'idle' && <div className="demo-progress">
          {demo.upload !== 'failed' && <ol className="fl-steps" aria-hidden="true">{['Upload the file', 'Analyze it', 'List the changes'].map((label, i) => {
            const at = demo.upload === 'done' ? 3 : demo.upload === 'analyzing' ? 1 : 0
            return <li key={label} data-state={i < at ? 'done' : i === at ? 'active' : 'waiting'}>{label}</li>
          })}</ol>}
          {busy && <SteelBar />}
          <p role="status" className="demo-status">{UPLOAD_TEXT[demo.upload]}</p>
        </div>}
        {demo.upload === 'done' && <button type="button" className="demo-link" onClick={() => void navigate({ to: '/radar', search: { workspace: demo.workspaceId } })}>See what changed</button>}
      </>}
      <div className="demo-dots" aria-hidden="true">{DEMO_STEPS.map((s, i) => <i key={s.title} data-on={i === index} />)}</div>
      <div className="demo-actions">
        <button type="button" className="demo-link" onClick={() => updateDemo({ tourOpen: false })}>Skip tour</button>
        <span />
        {index > 0 && <button type="button" className="demo-secondary" onClick={() => go(index - 1)}>Back</button>}
        <button type="button" className="demo-primary" onClick={() => last ? updateDemo({ tourOpen: false }) : go(index + 1)}>{step.next ?? 'Next'}</button>
      </div>
    </section>
  </>
}

/** The walkthrough. Rendered by AppShell for anonymous users only. */
export function DemoOverlay({ userId }: { userId: string }) {
  const demo = useDemoState()
  const mine = demo && demo.userId === userId && demo.workspaceId ? demo : null
  return mine?.tourOpen ? <Tour demo={mine} /> : null
}

/** The small "Demo" tab in the app header: the not-saved and confidentiality notes, and the tour replay. */
export function DemoTab({ userId }: { userId: string }) {
  const demo = useDemoState()
  const mine = demo && demo.userId === userId && demo.workspaceId ? demo : null
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [open])
  const replay = () => {
    if (!mine) return
    setOpen(false)
    updateDemo({ tourOpen: true, step: 0, goto: mine.workspaceId })
    void navigate({ to: '/app', search: { workspace: mine.workspaceId, sources: true } })
  }
  return <div className="demo-tab" ref={root}>
    <button type="button" className="demo-badge" aria-expanded={open} aria-controls="demo-pop" onClick={() => setOpen(o => !o)}>
      <span>Demo</span><span className="demo-badge-sub">nothing is saved</span><ChevronDown size={13} aria-hidden="true" />
    </button>
    {open && <div id="demo-pop" className="demo-pop">
      <p role="note">Demo mode: nothing you do here is saved. Don’t upload real or confidential files.</p>
      {mine && <button type="button" className="demo-primary" onClick={replay}>Replay tour</button>}
    </div>}
  </div>
}
