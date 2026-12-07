import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/design-system/footprint-0a8b1a'
import { SiteLayout } from '@/components/site-layout'
import { pageHead } from '@/components/page-head'
import { LoaderCard, LoaderScreen, SteelBar } from '@/components/app/loader'
import { supabase } from '@/integrations/supabase/client'
import { DemoSignInError, startDemo, type DemoProgress } from '@/lib/demo-start'

export const Route = createFileRoute('/demo')({
  ssr: false,
  head: () => pageHead('Try a demo — Footprint AI', 'Explore a sample robotics project in Footprint AI. No account needed.'),
  component: Demo,
})

type View =
  | { kind: 'checking' }
  | { kind: 'confirm'; email: string }
  | { kind: 'seeding'; progress: DemoProgress }
  | { kind: 'error'; signIn: boolean; message: string }

function Demo() {
  const navigate = useNavigate()
  const [view, setView] = useState<View>({ kind: 'checking' })
  const started = useRef(false)
  const running = useRef(false)

  const run = useCallback(async () => {
    if (running.current) return
    running.current = true
    try {
      const { workspaceId } = await startDemo(progress => setView({ kind: 'seeding', progress }))
      await navigate({ to: '/app', search: { workspace: workspaceId, sources: true }, replace: true })
    } catch (e) {
      setView({ kind: 'error', signIn: e instanceof DemoSignInError, message: e instanceof Error ? e.message : 'Something went wrong.' })
    } finally { running.current = false }
  }, [navigate])

  // Decided once, from the session found on arrival: a real account is never signed out without a click.
  useEffect(() => {
    if (started.current) return
    started.current = true
    void supabase.auth.getSession().then(({ data }) => {
      const user = data.session?.user
      if (user && !user.is_anonymous) setView({ kind: 'confirm', email: user.email ?? 'your account' })
      else void run()
    }).catch(() => setView({ kind: 'error', signIn: true, message: 'Could not check your session.' }))
  }, [run])

  if (view.kind === 'checking' || view.kind === 'seeding') return <LoaderScreen>
    {view.kind === 'checking' && <div role="status"><LoaderCard kicker="Demo" title="Preparing the demo…"><SteelBar /></LoaderCard></div>}
    {view.kind === 'seeding' && <LoaderCard kicker="Demo" title="Setting up the sample project">
      <p className="fl-detail">Adding a fictional rover team’s files and workspaces.</p>
      <SteelBar value={view.progress.done} max={view.progress.total} label="Demo setup progress" />
      <p role="status" className="fl-detail">{view.progress.label}</p>
    </LoaderCard>}
  </LoaderScreen>

  return <SiteLayout><main className="site-width"><section className="simple-page">
    <p className="section-kicker">Demo</p>
    {view.kind === 'confirm' && <>
      <h1>Start the demo?</h1>
      <p>You are signed in as {view.email}. The demo runs as a guest, so starting it signs you out on this browser. Your workspaces are not changed.</p>
      <div className="flex flex-wrap gap-3 mt-6">
        <Button variant="primary" onClick={() => { setView({ kind: 'checking' }); void run() }}>Sign out and start demo</Button>
        <Link to="/app" className="site-link">Back to my workspace</Link>
      </div>
    </>}
    {view.kind === 'error' && <>
      <h1>The demo could not start.</h1>
      <p role="alert">{view.signIn ? 'Guest access is not available right now. Try again, or log in and add your own files.' : 'The sample project did not finish loading. Try again, or log in and add your own files.'}</p>
      <details className="text-muted-foreground"><summary>Technical details</summary><p>{view.message}</p></details>
      <div className="flex flex-wrap gap-3 mt-6">
        <Button variant="primary" onClick={() => { setView({ kind: 'checking' }); void run() }}>Try again</Button>
        <Link to="/login" className="site-link">Log in or sign up</Link>
      </div>
    </>}
  </section></main></SiteLayout>
}
