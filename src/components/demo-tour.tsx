/** Demo-only chrome: the "nothing is saved" banner and the guided walkthrough. Presentational apart from navigation. */
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { DEMO_QUESTION, DEMO_VOLTAGE_ALERT_TITLE } from '@/lib/demo-seed'
import { updateDemo, useDemoState, type DemoState, type DemoUpload } from '@/lib/demo-state'
import './demo.css'

type Step = { title: string; body: string; target?: string; next?: string }

export const DEMO_STEPS: Step[] = [
  { title: 'The sources', body: 'These are the 10 documents a real hardware team keeps. Footprint reads every one.', target: '.ax-sources' },
  { title: 'Radar', body: 'Footprint found 6 places where they disagree. (This sample was analyzed ahead of time.)', target: '.ax-modes a[href^="/radar"]', next: 'Open Radar' },
  { title: 'The evidence', body: 'Both quotes, one above the other. The spec says 24 V; the design review says 12 V. The file chips below open each document.', target: `article[aria-label="${DEMO_VOLTAGE_ALERT_TITLE}"]` },
  { title: 'Ask', body: 'The question is filled in. Press send: the answer is generated live and cites the files it used. Click a citation to check it.', target: '.ax-composer' },
  { title: 'Change detection', body: 'A revised spec arrives with the same file name. Upload it and Footprint re-analyzes it live, then lists what changed on Radar.' },
  { title: 'Explore', body: 'You’re free to explore. Nothing here is saved.', next: 'Finish' },
]

const UPLOAD_TEXT: Record<DemoUpload, string> = {
  idle: '',
  requested: 'Starting the upload…',
  uploading: 'Uploading the revised spec…',
  analyzing: 'Analyzing live. This can take a minute.',
  done: 'Done. Open Radar and look for “Recent source changes”.',
  failed: 'The live upload or analysis did not finish. If the spec was replaced, you can retry with Reanalyze in its menu under Sources. The rest of the demo still works.',
}

/** Tracks the target's position (it may appear later, scroll, or resize) and prepares it once it shows up. */
function useSpotlight(selector: string | undefined) {
  const [rect, setRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null)
  useEffect(() => {
    setRect(null)
    if (!selector) return
    let prepared = false
    const measure = () => {
      const el = document.querySelector(selector)
      if (!el) { setRect(null); return }
      if (!prepared) {
        prepared = true
        const details = el.querySelector(':scope > details')
        if (details) (details as HTMLDetailsElement).open = true
        el.scrollIntoView?.({ block: 'nearest' })
      }
      const r = el.getBoundingClientRect()
      const next = r.width && r.height ? { top: r.top, left: r.left, width: r.width, height: r.height } : null
      setRect(prev => JSON.stringify(prev) === JSON.stringify(next) ? prev : next)
    }
    measure()
    const timer = setInterval(measure, 250)
    return () => clearInterval(timer)
  }, [selector])
  return rect
}

function useStepNavigation(demo: DemoState) {
  const navigate = useNavigate()
  const workspace = demo.workspaceId
  return (step: number) => {
    updateDemo({ step })
    if (step === 0) void navigate({ to: '/app', search: { workspace, sources: true } })
    else if (step === 2) void navigate({ to: '/radar', search: { workspace } })
    else if (step === 3) void navigate({ to: '/app', search: { workspace, ask: DEMO_QUESTION } })
    else if (step === 4) void navigate({ to: '/app', search: { workspace } })
  }
}

function Tour({ demo }: { demo: DemoState }) {
  const index = Math.min(Math.max(demo.step, 0), DEMO_STEPS.length - 1)
  const step = DEMO_STEPS[index]!
  const go = useStepNavigation(demo)
  const navigate = useNavigate()
  const rect = useSpotlight(step.target)
  const last = index === DEMO_STEPS.length - 1
  const busy = demo.upload === 'requested' || demo.upload === 'uploading' || demo.upload === 'analyzing'
  // Keep the card on the opposite side from whatever it is pointing at.
  const side = rect && rect.left + rect.width / 2 > window.innerWidth / 2 ? 'left' : 'right'
  const edge = rect && rect.top + rect.height / 2 > window.innerHeight * 0.6 ? 'top' : 'bottom'

  const upload = () => {
    updateDemo({ upload: 'requested' })
    void navigate({ to: '/app', search: { workspace: demo.workspaceId } })
  }

  return <>
    {rect && <div className="demo-spot" aria-hidden="true" style={{ top: rect.top - 6, left: rect.left - 6, width: rect.width + 12, height: rect.height + 12 }} />}
    <section className="demo-card" data-side={side} data-edge={edge} role="dialog" aria-label="Demo walkthrough">
      <p className="demo-kicker">Step {index + 1} of {DEMO_STEPS.length}</p>
      <h2>{step.title}</h2>
      <p>{step.body}</p>
      {index === 4 && <>
        <button type="button" className="demo-primary" disabled={busy || demo.upload === 'done'} onClick={upload}>Upload the revised spec</button>
        {demo.upload !== 'idle' && <p role="status" className="demo-status">{UPLOAD_TEXT[demo.upload]}</p>}
        {demo.upload === 'done' && <button type="button" className="demo-link" onClick={() => void navigate({ to: '/radar', search: { workspace: demo.workspaceId } })}>See what changed</button>}
      </>}
      <div className="demo-dots" aria-hidden="true">{DEMO_STEPS.map((s, i) => <i key={s.title} data-on={i === index} />)}</div>
      <div className="demo-actions">
        <button type="button" className="demo-link" onClick={() => updateDemo({ tourOpen: false })}>Skip</button>
        <span />
        {index > 0 && <button type="button" className="demo-secondary" onClick={() => go(index - 1)}>Back</button>}
        <button type="button" className="demo-primary" onClick={() => last ? updateDemo({ tourOpen: false }) : go(index + 1)}>{step.next ?? 'Next'}</button>
      </div>
    </section>
  </>
}

/** Rendered by AppShell for anonymous users only. */
export function DemoOverlay({ userId }: { userId: string }) {
  const demo = useDemoState()
  const mine = demo && demo.userId === userId && demo.workspaceId ? demo : null
  return <>
    <div className="demo-banner" role="note">
      <span>Demo mode: nothing you do here is saved. Don’t upload real or confidential files.</span>
      {mine && !mine.tourOpen && <button type="button" className="demo-link" onClick={() => updateDemo({ tourOpen: true, step: 0 })}>Show walkthrough</button>}
    </div>
    {mine?.tourOpen && <Tour demo={mine} />}
  </>
}
