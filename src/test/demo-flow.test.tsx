/** Demo route, seeding, walkthrough and header chrome. Supabase is a fake in memory; nothing leaves the test. */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const inserted: Record<string, any[]> = {}
  const auth = { getSession: vi.fn(), signOut: vi.fn(), signInAnonymously: vi.fn() }
  const upload = vi.fn()
  const remove = vi.fn()
  const deleted: string[] = []
  const from = (table: string) => {
    let rows: any[] = []
    const q: any = {
      insert: (value: any) => { rows = ([] as any[]).concat(value).map((r, i) => ({ id: `${table}-${(inserted[table]?.length ?? 0) + i}`, ...r })); (inserted[table] ??= []).push(...rows); return q },
      select: () => { if (!rows.length) rows = inserted[table] ?? []; return q },
      delete: () => { deleted.push(table); rows = []; return q },
      eq: () => q,
      order: () => Promise.resolve({ data: [{ id: 'collection-1' }], error: null }),
      single: () => Promise.resolve({ data: rows[0], error: null }),
      then: (ok: any) => ok({ data: rows, error: null }),
    }
    return q
  }
  return { inserted, deleted, remove, auth, upload, from, navigate: vi.fn(), user: { current: null as any } }
})

vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: h.auth, from: h.from, storage: { from: () => ({ upload: h.upload, remove: h.remove }) } } }))
vi.mock('@/lib/extract-text', () => ({ extractText: async (f: File) => ({ text: `text of ${f.name}`, truncated: false }) }))
vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => h.navigate,
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}))
vi.mock('@/components/site-layout', () => ({ SiteLayout: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: h.user.current, loading: false, signOut: h.auth.signOut }) }))
vi.mock('@/components/workspace-picker', () => ({ WorkspacePicker: () => null }))
vi.mock('@/components/workspace-tree', () => ({ WorkspaceTree: () => null }))
vi.mock('@/components/landing/shared', () => ({ Mark: () => null }))
vi.mock('@/components/app/entry', () => ({ entryReady: () => {} }))

import { Route } from '@/routes/demo'
import { AppShell } from '@/components/app-shell'
import { DemoOverlay, DemoTab, DEMO_STEPS } from '@/components/demo-tour'
import { reportDemoAnalysis, useDemoUpload, useDemoWorkspace } from '@/lib/demo-app'
import { placeCard } from '@/lib/demo-place'
import { DEMO_ALERTS, DEMO_SOURCES, DEMO_SPEC_FILE } from '@/lib/demo-seed'
import { DemoSignInError, discardDemoData, startDemo } from '@/lib/demo-start'
import { DEMO_QUESTION_LIMIT, beginDemo, clearDemo, readDemo, takeDemoQuestion, updateDemo } from '@/lib/demo-state'

const Demo = (Route as unknown as { options: { component: () => ReactNode } }).options.component
const anonymous = { id: 'anon-1', is_anonymous: true }

beforeEach(() => {
  vi.stubGlobal('File', NodeFile)
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, headers: new Headers({ 'content-type': 'application/pdf' }), blob: async () => new NodeBlob(['bytes']) })))
  for (const k of Object.keys(h.inserted)) delete h.inserted[k]
  h.auth.getSession.mockReset().mockResolvedValue({ data: { session: null } })
  h.auth.signOut.mockReset().mockResolvedValue({ error: null })
  h.auth.signInAnonymously.mockReset().mockResolvedValue({ data: { user: anonymous }, error: null })
  h.upload.mockReset().mockResolvedValue({ error: null })
  h.navigate.mockReset()
  h.remove.mockReset().mockResolvedValue({ error: null })
  h.deleted.length = 0
  h.user.current = null
  localStorage.clear()
  clearDemo()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('seeding', () => {
  it('creates the workspace tree, ready sources, linked claims and six alerts on the main workspace', async () => {
    const progress = vi.fn()
    const { workspaceId } = await startDemo(progress)
    const spaces = h.inserted['workspaces']!
    const idOf = (name: string) => spaces.find(w => w.name === name)!.id
    expect(spaces.every(w => w.owner_id === 'anon-1')).toBe(true)
    expect(spaces.map(w => [w.name, w.parent_id])).toEqual([
      ['Atlas Rover (demo)', null],
      ['Power & Drive', workspaceId],
      ['Battery', idOf('Power & Drive')],
      ['Controls & Comms', workspaceId],
      ['Thermal & Mechanical', workspaceId],
    ])
    const all = h.inserted['sources']!
    for (const s of all) expect(s.file_path.startsWith(`${s.workspace_id}/`)).toBe(true)
    const names = (id: string) => all.filter(s => s.workspace_id === id).map(s => s.title)
    for (const [name, files] of [['Power & Drive', 2], ['Battery', 1], ['Controls & Comms', 2], ['Thermal & Mechanical', 2]] as const) expect(names(idOf(name))).toHaveLength(files)
    const sources = all.filter(s => s.workspace_id === workspaceId)
    expect(sources).toHaveLength(10)
    // Sub-workspaces hold copies, so nothing is missing from the main workspace.
    for (const s of all) expect(names(workspaceId)).toContain(s.title)
    for (const s of sources) {
      expect(s).toMatchObject({ workspace_id: workspaceId, collection_id: 'collection-1', source_type: 'file', status: 'ready', engineering_analysis_status: 'complete' })
      expect(s.content_text).toBe(`text of ${s.title}`)
      expect(s.metadata.analyzed_hash).toMatch(/^[0-9a-f]{64}$/)
      expect(s.metadata.analysis_version).toBe(1)
    }
    const claims = h.inserted['engineering_claims']!.filter(c => c.workspace_id === workspaceId)
    expect(claims).toHaveLength(DEMO_SOURCES.reduce((n, s) => n + s.claims.length, 0))
    expect(claims.every(c => !('key' in c))).toBe(true)
    const alerts = h.inserted['engineering_alerts']!
    expect(alerts).toHaveLength(DEMO_ALERTS.length)
    const ids = new Set(claims.map(c => c.id))
    for (const a of alerts) {
      expect(a.workspace_id).toBe(workspaceId)
      expect(ids.has(a.new_claim_id)).toBe(true)
      expect(a.related_claim_id === null || ids.has(a.related_claim_id)).toBe(true)
    }
    expect(h.upload).toHaveBeenCalledTimes(17)
    expect(readDemo()).toMatchObject({ userId: 'anon-1', workspaceId, step: 0, tourOpen: true, questions: 0, branchId: idOf('Power & Drive') })
    expect(JSON.parse(localStorage.getItem('fp-ws-expanded')!)).toEqual([workspaceId, idOf('Power & Drive')])
  })

  it('signs a leftover session out before starting fresh', async () => {
    h.auth.getSession.mockResolvedValue({ data: { session: { user: anonymous } } })
    await startDemo(() => {})
    expect(h.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(h.auth.signOut.mock.invocationCallOrder[0]!).toBeLessThan(h.auth.signInAnonymously.mock.invocationCallOrder[0]!)
  })

  it('reports a disabled anonymous sign-in without writing anything', async () => {
    h.auth.signInAnonymously.mockResolvedValue({ data: { user: null }, error: { message: 'Anonymous sign-ins are disabled' } })
    await expect(startDemo(() => {})).rejects.toBeInstanceOf(DemoSignInError)
    expect(h.inserted).toEqual({})
  })
})

describe('discarding demo data', () => {
  it('removes the visitor’s files and workspaces', async () => {
    h.inserted['workspaces'] = [{ id: 'ws-1' }]
    h.inserted['sources'] = [{ file_path: 'ws-1/a.pdf' }, { file_path: null }]
    h.auth.getSession.mockResolvedValue({ data: { session: { user: anonymous } } })
    await discardDemoData()
    expect(h.remove).toHaveBeenCalledWith(['ws-1/a.pdf'])
    expect(h.deleted).toEqual(['workspaces'])
  })

  it('never touches a real account or a signed-out visitor', async () => {
    h.inserted['workspaces'] = [{ id: 'ws-1' }]
    for (const session of [null, { user: { id: 'u', is_anonymous: false } }, { user: { id: 'u' } }]) {
      h.auth.getSession.mockResolvedValue({ data: { session } })
      await discardDemoData()
    }
    expect(h.deleted).toEqual([])
    expect(h.remove).not.toHaveBeenCalled()
  })
})

describe('/demo route', () => {
  it('does not touch a real account until the visitor confirms', async () => {
    h.auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u', email: 'person@example.test', is_anonymous: false } } } })
    render(<Demo />)
    expect(await screen.findByText(/signed in as person@example.test/)).toBeInTheDocument()
    expect(h.auth.signOut).not.toHaveBeenCalled()
    expect(h.auth.signInAnonymously).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out and start demo' }))
    await waitFor(() => expect(h.navigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/app' })))
    expect(h.auth.signInAnonymously).toHaveBeenCalledTimes(1)
  })

  it('starts straight away for a visitor and shows a friendly fallback when guest access is off', async () => {
    h.auth.signInAnonymously.mockResolvedValue({ data: { user: null }, error: { message: 'Anonymous sign-ins are disabled' } })
    render(<Demo />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Guest access is not available')
    expect(screen.getByRole('link', { name: 'Log in or sign up' })).toHaveAttribute('href', '/login')
    expect(h.navigate).not.toHaveBeenCalled()
  })
})

describe('walkthrough', () => {
  it('moves through seven steps, navigating where needed, and can be skipped and replayed', () => {
    beginDemo('anon-1', 'ws-1', 'ws-power')
    render(<><DemoTab userId="anon-1" /><DemoOverlay userId="anon-1" /></>)
    expect(DEMO_STEPS.map(x => x.id)).toEqual(['sources', 'workspaces', 'radar', 'evidence', 'ask', 'updates', 'explore'])
    expect(screen.getByText('Step 1 of 7')).toBeInTheDocument()
    const openTab = () => fireEvent.click(screen.getByRole('button', { name: /nothing is saved/ }))
    openTab()
    expect(screen.getByRole('note')).toHaveTextContent('Demo mode: nothing you do here is saved. Don’t upload real or confidential files.')
    openTab()
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    click('Next')
    expect(screen.getByRole('heading', { name: 'Workspaces' })).toBeInTheDocument()
    expect(h.navigate).toHaveBeenLastCalledWith({ to: '/app', search: { workspace: 'ws-1' } })
    click('Open Power & Drive')
    expect(readDemo()?.goto).toBe('ws-power')
    click('Back to the main one')
    expect(readDemo()?.goto).toBe('ws-1')
    click('Next')
    click('Open Needs attention')
    expect(h.navigate).toHaveBeenLastCalledWith({ to: '/radar', search: { workspace: 'ws-1' } })
    click('Next')
    expect(h.navigate).toHaveBeenLastCalledWith({ to: '/app', search: { workspace: 'ws-1', ask: 'What is the main bus voltage?' } })
    click('Next')
    click('Upload the revised spec')
    expect(readDemo()).toMatchObject({ upload: 'requested', goto: 'ws-1' })
    click('Back')
    expect(screen.getByText('Step 5 of 7')).toBeInTheDocument()
    click('Skip tour')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    openTab()
    click('Replay tour')
    expect(screen.getByText('Step 1 of 7')).toBeInTheDocument()
    expect(h.navigate).toHaveBeenLastCalledWith({ to: '/app', search: { workspace: 'ws-1', sources: true } })
  })

  it('closes on Escape, but leaves the key to an open menu', () => {
    beginDemo('anon-1', 'ws-1')
    render(<DemoOverlay userId="anon-1" />)
    const menu = document.body.appendChild(document.createElement('div'))
    menu.setAttribute('role', 'menu')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    menu.remove()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('switches the page to a requested workspace once', () => {
    beginDemo('anon-1', 'ws-1', 'ws-power')
    updateDemo({ goto: 'ws-power' })
    const go = vi.fn()
    const hook = renderHook((ids: string[]) => useDemoWorkspace({ enabled: true, ids, go }), { initialProps: [] as string[] })
    expect(go).not.toHaveBeenCalled()
    act(() => hook.rerender(['ws-1', 'ws-power']))
    expect(go).toHaveBeenCalledTimes(1)
    expect(go).toHaveBeenCalledWith('ws-power')
    expect(readDemo()?.goto).toBeUndefined()
  })

  it('stays hidden for a different anonymous user', () => {
    beginDemo('someone-else', 'ws-1')
    render(<DemoOverlay userId="anon-1" />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('feeds the revised spec to the page upload exactly once, then records the analysis result', async () => {
    beginDemo('anon-1', 'ws-1')
    updateDemo({ upload: 'requested' })
    const upload = { current: vi.fn(async (_f: File) => 'added' as const) }
    const hook = renderHook((ready: boolean) => useDemoUpload({ enabled: true, workspaceId: 'ws-1', ready, upload }), { initialProps: false })
    expect(upload.current).not.toHaveBeenCalled()
    await act(async () => { hook.rerender(true) })
    await waitFor(() => expect(readDemo()?.upload).toBe('analyzing'))
    expect(upload.current).toHaveBeenCalledTimes(1)
    expect(upload.current.mock.calls[0]![0].name).toBe(DEMO_SPEC_FILE)
    expect(fetch).toHaveBeenCalledWith(`/demo/atlas/v2/${DEMO_SPEC_FILE}`)
    act(() => reportDemoAnalysis('Other.pdf', 'complete'))
    expect(readDemo()?.upload).toBe('analyzing')
    act(() => reportDemoAnalysis(DEMO_SPEC_FILE, 'failed'))
    expect(readDemo()?.upload).toBe('failed')
  })

  it('does not claim success when the revision is skipped as already present', async () => {
    beginDemo('anon-1', 'ws-1')
    updateDemo({ upload: 'requested' })
    const upload = { current: vi.fn(async (_f: File) => 'skipped' as const) }
    renderHook(() => useDemoUpload({ enabled: true, workspaceId: 'ws-1', ready: true, upload }))
    await waitFor(() => expect(readDemo()?.upload).toBe('failed'))
  })

  it(`caps chat at ${DEMO_QUESTION_LIMIT} questions`, () => {
    beginDemo('anon-1', 'ws-1')
    for (let i = 0; i < DEMO_QUESTION_LIMIT; i++) expect(takeDemoQuestion('anon-1')).toBe(true)
    expect(takeDemoQuestion('anon-1')).toBe(false)
  })
})

describe('app header', () => {
  const shell = () => <AppShell workspaces={[]} value="" onChange={() => {}} mode="ask" email={null} onSignOut={() => {}}>content</AppShell>

  it('shows the demo badge and Exit demo only to anonymous users', () => {
    h.user.current = anonymous
    render(shell())
    expect(screen.getByText('Demo')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Exit demo' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Log out' })).not.toBeInTheDocument()
    cleanup()
    h.user.current = { id: 'u', is_anonymous: false }
    render(shell())
    expect(screen.queryByText('Demo')).not.toBeInTheDocument()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument()
  })
})

describe('exit demo', () => {
  it('shows a loading screen the moment Exit demo is clicked', async () => {
    h.user.current = anonymous
    render(<AppShell workspaces={[]} value="" onChange={() => {}} mode="ask" email={null} onSignOut={() => {}}>content</AppShell>)
    fireEvent.click(screen.getByRole('button', { name: 'Exit demo' }))
    expect(await screen.findByText('Leaving the demo…')).toBeInTheDocument()
    expect(screen.queryByText('content')).not.toBeInTheDocument()
  })
})

describe('walkthrough card placement', () => {
  const card = { width: 340, height: 260 }
  const view = { width: 1440, height: 900 }
  const hits = (t: { top: number; left: number; width: number; height: number }, p: { top: number; left: number }, c = card) =>
    p.left < t.left + t.width && p.left + c.width > t.left && p.top < t.top + t.height && p.top + c.height > t.top

  it('stays on screen and off its target on desktop and phone', () => {
    for (const target of [{ top: 90, left: 20, width: 260, height: 780 }, { top: 90, left: 1100, width: 320, height: 780 }, { top: 12, left: 700, width: 130, height: 40 }, { top: 760, left: 320, width: 760, height: 90 }]) {
      const p = placeCard(target, card, view)
      expect(hits(target, p)).toBe(false)
      expect(p.left >= 0 && p.left + card.width <= view.width && p.top >= 0 && p.top + card.height <= view.height).toBe(true)
    }
    const phone = { width: 375, height: 812 }, small = { width: 351, height: 300 }
    for (const target of [{ top: 12, left: 200, width: 92, height: 36 }, { top: 690, left: 10, width: 355, height: 60 }]) expect(hits(target, placeCard(target, small, phone), small)).toBe(false)
  })
})
