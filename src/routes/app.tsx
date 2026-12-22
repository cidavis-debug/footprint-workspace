import { AppSkeleton, Lines, Rows } from '@/components/app/loader'
import { createFileRoute, Link, Navigate } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Input } from '@/design-system/apple-inspired-bec754'
import { ArrowUp, ChevronRight, Copy, Ellipsis, Eye, FilePlus2, FileText, FolderUp, History, Link2, Paperclip, Plus, RotateCw, Search, SlidersHorizontal, SquarePen, Square, Trash2, Users, X } from 'lucide-react'
import { entryReady } from '@/components/app/entry'
import { ChatMarkdown } from '@/components/chat-markdown'
import { answerToMarkdown } from '@/lib/citation-markers'
import { needsPolling, sourceIndicator } from '@/lib/source-status'
import { partialTextFooter } from '@/lib/chat-partial'
import { ACCEPT_ATTR, extractText, finalize, isSupported, ExtractError, NeedsVisionError } from '@/lib/extract-text'
import { readScannedFile } from '@/lib/vision.functions'
import { VISION_LABEL, VISION_MAX_BYTES, visionMimeFor } from '@/lib/vision-core'
import { historyDate, pairMessages, type ConversationSummary } from '@/lib/conversation-history'
import { classifyUpload, sha256Hex, storedVersion } from '@/lib/upload-dedupe'
import { askFootprint, type Citation } from '@/lib/ask.functions'
import { analyzeEngineeringSource } from '@/lib/engineering.functions'
import { fetchLinkContent } from '@/lib/links.functions'
import { searchSources, type SourceSearchResult } from '@/lib/search.functions'
import { MIN_QUERY_CHARS } from '@/lib/source-search'
import { SourceEngineering } from '@/components/engineering-context'
import { pageHead } from '@/components/page-head'
import { type WorkspaceNode } from '@/components/workspace-picker'
import { AppShell } from '@/components/app-shell'
import { readSettings, shouldSend, useSettings } from '@/lib/settings'
import { useAuth } from '@/hooks/use-auth'
import { supabase } from '@/integrations/supabase/client'
import { SourceEvidenceDrawer } from '@/components/source-evidence-drawer'
import { SourcePreview } from '@/components/source-preview'
import { getRadar } from '@/lib/radar.functions'
import type { Passage } from '@/lib/quote-locate'
import { type EngineeringClaim, type EngineeringSource } from '@/lib/engineering-data'
import { canNest } from '@/lib/workspace-tree'
import { reportDemoAnalysis, useDemoUpload, type DemoUploadFn, useDemoWorkspace } from '@/lib/demo-app'
import { DEMO_LIMIT_MESSAGE, takeDemoQuestion } from '@/lib/demo-state'
import { askWithRetry } from '@/lib/ask-retry'
import { useWorkspaceAccess, withAccess } from '@/lib/sharing'
import { ShareDialog } from '@/components/share-dialog'
import { ConnectSources } from '@/components/connect-sources'
import { AUTO_UPDATES } from '@/lib/features'
import { supabaseConnections } from '@/lib/connections-api'
import { detectRevision, isSuperseded, readRevisionMeta, revisionCandidates, type RevisionGuess } from '@/lib/version-link'
import { keepSuperseded, linkRevision, recordRevision, undoRevision } from '@/lib/version-apply'

type BatchState = 'waiting' | 'working' | 'added' | 'skipped' | 'failed'
type Workspace = WorkspaceNode
type Collection = { id: string; name: string; description: string | null }
type Source = { id: string; title: string; source_type: string; status: string; collection_id: string | null; engineering_analysis_status: string; engineering_summary: string | null; metadata?: unknown }
/** Asked once when an upload looks like another version of a file already here. */
type RevisionAsk = { newId: string; newTitle: string; oldId: string; oldTitle: string; newer: boolean; reason: string }

export const Route = createFileRoute('/app')({ ssr: false, validateSearch: (s: Record<string, unknown>): { workspace?: string; sources?: boolean; ask?: string; go?: boolean } => ({ ...(typeof s['workspace'] === 'string' ? { workspace: s['workspace'] } : {}), ...(typeof s['ask'] === 'string' && s['ask'].length <= 500 ? { ask: s['ask'] } : {}), ...(s['sources'] === true ? { sources: true } : {}), ...(s['go'] === true && typeof s['ask'] === 'string' ? { go: true } : {}) }), head: () => pageHead('Workspace — Footprint AI', 'Ask cited questions across every source in your shared team workspace, from Drive and Jira to Slack and your PLM.'), component: Workspace })

/** The analysis fingerprint and version must survive a file replacement so the next analysis can tell what changed. */
function keepAnalysisMeta(metadata: unknown) {
  const m = metadata && typeof metadata === 'object' ? metadata as Record<string, unknown> : {}
  return { ...(typeof m['analyzed_hash'] === 'string' ? { analyzed_hash: m['analyzed_hash'] } : {}), ...(typeof m['analysis_version'] === 'number' ? { analysis_version: m['analysis_version'] } : {}) }
}

function Workspace() {
  const { workspace: requestedWorkspace, sources: requestedSources, ask: requestedAsk, go: autoSend } = Route.useSearch()
  const { user, loading, signOut } = useAuth()
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const [prefs] = useSettings(user?.id)
  const [rightCollapsed, setRightCollapsed] = useState(() => readSettings(user?.id).hideSources)
  const prefsRef = useRef(prefs); prefsRef.current = prefs
  const [menu, setMenu] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  useEffect(() => { if (requestedSources) { setSourcesOpen(true); setRightCollapsed(false) } }, [requestedSources])
  useEffect(() => {
    if (!menu) return
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as HTMLElement).closest('.ax-menu, .ax-menu-trigger')) setMenu(null) }
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close) }
  }, [menu])
  // Each notice gets a new id, so a repeated message replaces the old one visibly (the key remounts it) instead of looking unchanged.
  const [noticeState, setNoticeState] = useState({ text: '', id: 0 })
  const notice = noticeState.text
  const setNotice = (text: string) => setNoticeState(s => ({ text, id: s.id + 1 }))
  // Finished messages fade out on their own; in-progress ones (ending in …) stay until replaced.
  useEffect(() => { if (!noticeState.text || noticeState.text.endsWith('…')) return; const h = window.setTimeout(() => setNoticeState(s => s.id === noticeState.id ? { ...s, text: '' } : s), 9000); return () => window.clearTimeout(h) }, [noticeState])
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [activeWorkspace, setActiveWorkspace] = useState('')
  const [collections, setCollections] = useState<Collection[]>([])
  const [sources, setSources] = useState<Source[]>([])
  const [dataLoading, setDataLoading] = useState(true)
  const [loadedFor, setLoadedFor] = useState('') // workspace whose sources are on screen, for the list placeholders
  const [search, setSearch] = useState('')
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkUrl, setLinkUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [batch, setBatch] = useState<{ name: string; state: BatchState }[]>([])
  const [thread, setThread] = useState<{ question: string; answer: string; citations: Citation[]; pending: boolean; partial?: string | null }[]>([])
  const [asking, setAsking] = useState(false)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const searchFn = useServerFn(searchSources)
  const [textResults, setTextResults] = useState<SourceSearchResult | null>(null)
  const [searchingText, setSearchingText] = useState(false)
  const [focusSource, setFocusSource] = useState<string | null>(null)
  const askFn = useServerFn(askFootprint)
  const analyzeFn = useServerFn(analyzeEngineeringSource)
  const visionFn = useServerFn(readScannedFile)
  const fetchLinkFn = useServerFn(fetchLinkContent)
  const [fetchingLink, setFetchingLink] = useState<string | null>(null)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [previewHighlight, setPreviewHighlight] = useState<string | null>(null)
  // Links saved elsewhere (e.g. the browser extension) arrive as 'indexing' with no text; read them one at a time as soon as they show up.
  const autoFetched = useRef(new Set<string>())
  const linkQueue = useRef<Promise<unknown>>(Promise.resolve())
  const loadLinkRef = useRef<((id: string, check?: boolean) => Promise<void>) | null>(null)
  const [analyzing, setAnalyzing] = useState<string | null>(null)
  const [revisionAsks, setRevisionAsks] = useState<RevisionAsk[]>([])
  const [queued, setQueued] = useState<string[]>([])
  const [dragging, setDragging] = useState(false)
  const [prefill, setPrefill] = useState<{ text: string; n: number } | null>(null)
  useEffect(() => { if (requestedAsk) setPrefill(p => ({ text: requestedAsk, n: (p?.n ?? 0) + 1 })) }, [requestedAsk])
  const [bulk, setBulk] = useState('')
  const [alertKey, setAlertKey] = useState(0)
  // Conflicts waiting for a decision (the badge on "Needs attention" and the link in Files).
  const [openCount, setOpenCount] = useState(0)
  useEffect(() => {
    if (!activeWorkspace) { setOpenCount(0); return }
    let cancelled = false
    void supabase.from('engineering_alerts').select('id', { count: 'exact', head: true }).eq('workspace_id', activeWorkspace).in('status', ['open', 'reviewed']).then(({ count }) => { if (!cancelled) setOpenCount(count ?? 0) })
    return () => { cancelled = true }
  }, [activeWorkspace, alertKey])
  // Questions typed on another screen arrive here already sent.
  const askRef = useRef<((q: string) => Promise<void>) | null>(null)
  const analyzeRef = useRef<((id: string) => Promise<void>) | null>(null)
  const sentAsk = useRef('')
  useEffect(() => {
    if (!autoSend || !requestedAsk || dataLoading || !activeWorkspace || (requestedWorkspace && activeWorkspace !== requestedWorkspace)) return
    const key = `${activeWorkspace}|${requestedAsk}`, fn = askRef.current
    if (sentAsk.current === key || !fn) return
    sentAsk.current = key; void fn(requestedAsk)
  }, [autoSend, requestedAsk, dataLoading, activeWorkspace, requestedWorkspace])
  const fileInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const evidenceFn = useServerFn(getRadar)
  const [evidence, setEvidence] = useState<{ source: EngineeringSource; claims: EngineeringClaim[]; quote: string; location: string | null; passage: Passage | null } | null>(null)
  const requestId = useRef(0)
  const analysisQueue = useRef<Promise<unknown>>(Promise.resolve())
  const currentWorkspace = useRef(activeWorkspace)
  // Sharing: demo visitors are left out. Until the answer arrives nothing automatic is written.
  const { access, ready: accessReady } = useWorkspaceAccess(user && !user.is_anonymous ? user.id : null, workspaces.map(w => w.id))
  const myRole = access?.get(activeWorkspace)?.role
  const canEdit = myRole !== 'viewer'
  // Every file is checked for conflicts when it arrives; new files wait while their version link is settled.
  const holdAnalysis = useRef(new Set<string>()), autoChecked = useRef(new Set<string>())
  useEffect(() => {
    if (!AUTO_UPDATES || !accessReady || !canEdit || user?.is_anonymous) return
    for (const s of sources) {
      if (s.status !== 'ready' || s.engineering_analysis_status !== 'pending' || queued.includes(s.id) || holdAnalysis.current.has(s.id) || autoChecked.current.has(s.id)) continue
      autoChecked.current.add(s.id); void analyzeRef.current?.(s.id)
    }
  }, [sources, queued, accessReady, canEdit, user])
  const [shareOpen, setShareOpen] = useState(false)
  const [connectOpen, setConnectOpen] = useState(false)
  // Returning from a provider's consent page lands on /app?connections=open: reopen Connect sources.
  const [connectReturn, setConnectReturn] = useState<{ connected?: string; failed?: string } | null>(null)
  useEffect(() => { const q = new URLSearchParams(window.location.search); if (q.get('connections') === 'open') { setConnectOpen(true); const connected = q.get('connected') ?? undefined, status = q.get('connect'); setConnectReturn(connected ? { connected } : status ? { failed: status === 'failed' ? (q.get('why') || 'failed') : status } : null); q.delete('connections'); q.delete('connected'); q.delete('connect'); q.delete('why'); window.history.replaceState(null, '', `${window.location.pathname}${q.size ? `?${q}` : ''}`) } }, [])
  useEffect(() => { setShareOpen(false); setLinkOpen(false) }, [activeWorkspace])
  const mainRef = useRef<HTMLElement>(null)
  const dockRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const dock = dockRef.current, main = mainRef.current
    if (!dock || !main) return
    const ro = new ResizeObserver(() => main.style.setProperty('--dock-height', `${dock.offsetHeight}px`))
    ro.observe(dock)
    return () => ro.disconnect()
  })
  currentWorkspace.current = activeWorkspace
  const lastTurn = useRef<HTMLElement>(null)
  useEffect(() => { if (!loading) entryReady() }, [loading])
  useEffect(() => { if (thread.length) lastTurn.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }) }, [thread.length])
  useEffect(() => { setThread([]); setEvidence(null); setConversationId(null); setConversations([]); setTextResults(null); setPreviewId(null); setPreviewHighlight(null) }, [activeWorkspace])
  useEffect(() => {
    if (!accessReady || !canEdit) return
    for (const s of sources) {
      if (s.source_type !== 'link' || s.status !== 'indexing' || autoFetched.current.has(s.id)) continue
      autoFetched.current.add(s.id)
      linkQueue.current = linkQueue.current.then(() => loadLinkRef.current?.(s.id, AUTO_UPDATES)).catch(() => undefined)
    }
  }, [sources, accessReady, canEdit])
  // Search inside the text of every source (debounced); the box above still filters source names instantly.
  useEffect(() => {
    const q = search.trim()
    if (q.length < MIN_QUERY_CHARS || !activeWorkspace) { setTextResults(null); setSearchingText(false); return }
    let cancelled = false
    setSearchingText(true)
    const timer = setTimeout(() => {
      void searchFn({ data: { workspaceId: activeWorkspace, query: q } })
        .then(r => { if (!cancelled) setTextResults(r) })
        .catch(() => { if (!cancelled) setTextResults({ groups: [], sourcesMatched: 0, truncated: false, error: 'Search failed. Please try again.' }) })
        .finally(() => { if (!cancelled) setSearchingText(false) })
    }, 350)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [search, activeWorkspace])

  useEffect(() => {
    if (!user) return
    let cancelled = false
    setDataLoading(true)
    void (async () => {
      const { data: ws } = await supabase.from('workspaces').select('id, name, parent_id').order('created_at')
      if (cancelled) return
      const list = ws ?? []
      setWorkspaces(list)
      const preferred = list.find(w => w.id === prefsRef.current.defaultWorkspace)?.id
      const first = preferred ?? list[0]?.id ?? ''
      setActiveWorkspace(current => list.some(w => w.id === requestedWorkspace) ? requestedWorkspace ?? first : current || first)
      setDataLoading(false)
    })()
    return () => { cancelled = true }
  }, [user, requestedWorkspace])

  useEffect(() => {
    if (!activeWorkspace) { setCollections([]); setSources([]); return }
    let cancelled = false
    void (async () => {
      const [{ data: cols }, { data: srcs }] = await Promise.all([
        supabase.from('collections').select('id, name, description').eq('workspace_id', activeWorkspace).order('created_at'),
        supabase.from('sources').select('id, title, source_type, status, collection_id, engineering_analysis_status, engineering_summary, metadata').eq('workspace_id', activeWorkspace).order('created_at'),
      ])
      if (cancelled) return
      setCollections(cols ?? [])
      setSources(srcs ?? [])
      setLoadedFor(activeWorkspace)
    })()
    return () => { cancelled = true }
  }, [activeWorkspace])

  // Keep the list, statuses and review suggestions fresh without a manual refresh while a source is being read or analyzed.
  const queuedCount = queued.length
  const sourcesRef = useRef(sources); sourcesRef.current = sources
  const polling = needsPolling(sources, queuedCount)
  useEffect(() => {
    if (!activeWorkspace || !polling) return
    let cancelled = false
    const timer = setInterval(() => {
      void supabase.from('sources').select('id, title, source_type, status, collection_id, engineering_analysis_status, engineering_summary, metadata').eq('workspace_id', activeWorkspace).order('created_at').then(({ data }) => {
        if (cancelled || currentWorkspace.current !== activeWorkspace || !data) return
        const before = sourcesRef.current
        if (JSON.stringify(before) === JSON.stringify(data)) return
        const finished = data.some(n => { const o = before.find(x => x.id === n.id); return o && o.engineering_analysis_status !== n.engineering_analysis_status && n.engineering_analysis_status === 'complete' })
        setSources(data)
        if (finished) setAlertKey(k => k + 1)
      })
    }, 4000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [activeWorkspace, polling])

  // Also closes the slide-over Sources panel on narrow screens so it does not cover what the walkthrough points at next.
  useDemoWorkspace({ enabled: !!user?.is_anonymous && !dataLoading, ids: workspaces.map(w => w.id), go: id => { setActiveWorkspace(id); setSourcesOpen(false) } })
  const demoUploadRef = useRef<DemoUploadFn | null>(null)
  useDemoUpload({ enabled: !!user?.is_anonymous, workspaceId: activeWorkspace, ready: sources.length > 0 && collections.length > 0 && !busy, upload: demoUploadRef })

  const visibleSources = useMemo(() => {
    const query = search.trim().toLowerCase()
    const list = query ? sources.filter(s => s.title.toLowerCase().includes(query)) : sources
    return [...list].sort((a, b) => Number(isSuperseded(a.metadata)) - Number(isSuperseded(b.metadata))) // replaced versions sink to the bottom
  }, [sources, search])

  const connectionsApi = useMemo(() => supabaseConnections(activeWorkspace), [activeWorkspace])

  // Connected apps are caught up when the app opens (at most every 30 minutes): changed files replace the old version in place.
  const [keptUp, setKeptUp] = useState<{ at: number; added: number } | null>(null)
  const caughtUp = useRef(false)
  const catchUpRef = useRef<((key: string) => Promise<void>) | null>(null)
  useEffect(() => {
    if (!AUTO_UPDATES || caughtUp.current || dataLoading || !activeWorkspace || !accessReady || !canEdit || !user || user.is_anonymous || busy) return
    const key = `fp-catchup:${user.id}`
    const last = Number(localStorage.getItem(key) ?? 0)
    if (Date.now() - last < 30 * 60 * 1000) { setKeptUp(k => k ?? (last ? { at: last, added: 0 } : null)); return }
    caughtUp.current = true
    void catchUpRef.current?.(key)
  }, [dataLoading, activeWorkspace, accessReady, canEdit, user, busy, connectionsApi])
  if (loading) return <AppSkeleton label="Opening your workspace…" />
  if (!user) return <Navigate to="/login" search={{ redirect: '/app' }} replace />

  const ask = async (question: string) => {
    if (!question.trim() || !activeWorkspace || asking) return
    // A courtesy cap for the demo, not a security control.
    if (user.is_anonymous && !takeDemoQuestion(user.id)) { setNotice(DEMO_LIMIT_MESSAGE); return }
    setAsking(true); setNotice('')
    const askedWorkspace = activeWorkspace
    const run = ++requestId.current
    setThread(t => [...t, { question, answer: '', citations: [], pending: true }])
    try {
      const r = await askWithRetry(() => askFn({ data: { workspaceId: askedWorkspace, question, ...(conversationId ? { conversationId } : {}) } }), () => run === requestId.current && currentWorkspace.current === askedWorkspace)
      if (run !== requestId.current) return
      if (currentWorkspace.current !== askedWorkspace) { setAsking(false); return }
      if (r.error) { setNotice(r.error); setThread(t => t.slice(0, -1)) }
      else {
        const { data: metaRows } = await supabase.from('sources').select('metadata').eq('workspace_id', askedWorkspace).limit(1000)
        const partial = partialTextFooter(metaRows ?? [])
        if (run !== requestId.current || currentWorkspace.current !== askedWorkspace) { setAsking(false); return }
        setThread(t => [...t.slice(0, -1), { question, answer: r.answer, citations: r.citations, pending: false, partial }]); if (r.conversationId) setConversationId(r.conversationId); if (r.historyError) setNotice(`Answered, but it could not be saved to history: ${r.historyError}`) }
    } catch { if (run !== requestId.current) return; if (currentWorkspace.current === askedWorkspace) { setNotice('Something went wrong asking Footprint AI.'); setThread(t => t.slice(0, -1)) } }
    setAsking(false)
  }
  askRef.current = ask
  const stop = () => {
    requestId.current++
    setThread(t => t.map((m, i) => i === t.length - 1 && m.pending ? { ...m, pending: false, answer: 'Generation stopped.' } : m))
    setAsking(false)
  }
  const collectionId = collections[0]?.id ?? null
  const loadConversations = async () => {
    const workspaceId = activeWorkspace
    if (!workspaceId) return
    setHistoryLoading(true)
    const { data, error } = await supabase.from('conversations').select('id, title, updated_at').eq('workspace_id', workspaceId).order('updated_at', { ascending: false }).limit(50)
    if (currentWorkspace.current !== workspaceId) return
    setHistoryLoading(false)
    if (error) { setNotice('Could not load conversation history.'); return }
    setConversations(data ?? [])
  }
  const newChat = () => { requestId.current++; setAsking(false); setThread([]); setEvidence(null); setConversationId(null); setMenu(null) }
  const openConversation = async (id: string) => {
    const workspaceId = activeWorkspace
    setMenu(null)
    const { data, error } = await supabase.from('messages').select('role, content, citations, created_at').eq('conversation_id', id)
    if (currentWorkspace.current !== workspaceId) return
    if (error) { setNotice(`Could not open that conversation: ${error.message}`); return }
    const turns = pairMessages(data ?? [])
    if (turns.length === 0) { setNotice('That conversation has no saved messages, so there is nothing to show.'); return }
    requestId.current++; setAsking(false); setEvidence(null); setNotice('')
    setThread(turns); setConversationId(id)
  }
  const deleteConversation = async (id: string) => {
    if (!window.confirm('Delete this conversation?')) return
    const { error } = await supabase.from('conversations').delete().eq('id', id)
    if (error) { setNotice(`Could not delete: ${error.message}`); return }
    setConversations(c => c.filter(x => x.id !== id))
    if (id === conversationId) newChat()
  }
  const openEvidence = async (citation: Citation) => {
    const workspaceId = activeWorkspace
    try {
      const context = await evidenceFn({ data: { workspaceId } })
      if (currentWorkspace.current !== workspaceId) return
      const source = context.sources.find(s => s.id === citation.id)
      if (!source) { setNotice('This source is no longer available.'); return }
      setEvidence({ source, claims: context.claims.filter(c => c.source_id === source.id), quote: citation.quote, location: citation.location ?? null, passage: citation.passage ?? null })
    } catch { setNotice('Could not load supporting evidence. Please try again.') }
  }

  // One analysis at a time: each source is compared with the claims of every source analyzed before it, so uploading several files at once can't miss pairs.
  const analyze = (id: string) => {
    setQueued(q => q.includes(id) ? q : [...q, id])
    const run = analysisQueue.current.then(() => runAnalysis(id)).finally(() => setQueued(q => q.filter(x => x !== id)))
    analysisQueue.current = run.catch(() => undefined)
    return run
  }
  analyzeRef.current = analyze
  const runAnalysis = async (id: string) => {
    setAnalyzing(id)
    setSources(s => s.map(x => x.id === id ? { ...x, engineering_analysis_status: 'processing' } : x))
    let status = 'failed'
    try { const r = await analyzeFn({ data: { sourceId: id } }); status = r.status === 'skipped' ? 'pending' : r.status; if (r.error) setNotice(r.error); else if (r.status === 'complete' && r.change) { const c = r.change, title = sources.find(x => x.id === id)?.title ?? 'source', parts = [c.changed && `${c.changed} value${c.changed === 1 ? '' : 's'} changed`, c.added && `${c.added} added`, c.removed && `${c.removed} removed`].filter(Boolean).join(', ') || 'no engineering claims changed'; setNotice(`“${title}” updated (v${c.from} → v${c.to}): ${parts}. ${c.raised} new alert${c.raised === 1 ? '' : 's'}, ${c.cleared} cleared. See Radar for details.`) }
      else if (r.status === 'complete') { const title = sources.find(x => x.id === id)?.title ?? 'source'; setNotice(r.claims === 0 ? `Checked “${title}”: nothing to compare yet.` : `Checked “${title}”: found ${r.claims} fact${r.claims === 1 ? '' : 's'} and ${r.alerts} conflict${r.alerts === 1 ? '' : 's'}${r.compared ? ` (compared with ${r.compared} from your other files)` : ''}.`) } } catch { setNotice('Could not check this file for conflicts. Your file is still saved.') }
    const { data } = await supabase.from('sources').select('engineering_analysis_status, engineering_summary').eq('id', id).maybeSingle()
    setSources(s => s.map(x => x.id === id ? { ...x, engineering_analysis_status: data?.engineering_analysis_status ?? status, engineering_summary: data?.engineering_summary ?? x.engineering_summary } : x))
    if (user.is_anonymous) reportDemoAnalysis(sources.find(x => x.id === id)?.title, data?.engineering_analysis_status === 'complete' && status === 'complete' ? 'complete' : 'failed')
    await keepSuperseded(supabase, id).catch(() => undefined) // a replaced file stays replaced when it is read again
    setAnalyzing(null); setAlertKey(k => k + 1)
  }
  const analyzeExisting = async (all = false) => {
    const todo = sources.filter(s => s.status === 'ready' && (all || s.engineering_analysis_status !== 'complete'))
    if (!todo.length) { setNotice('Everything is already checked.'); return }
    for (const [i, s] of todo.entries()) { setBulk(`Checking ${i + 1} of ${todo.length}…`); await analyze(s.id) }
    setBulk(''); setNotice(`${all ? 'Re-checked' : 'Analyzed'} ${todo.length} source${todo.length === 1 ? '' : 's'}. Open Needs attention to review any conflicts.`)
  }

  const uploadFile = async (file: File, batch = false, replaceConfirmed = false, targetWorkspace?: string): Promise<'added' | 'skipped' | 'failed'> => {
    if (!isSupported(file.name)) { setNotice('Supported files: PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx), CSV/TSV, JSON (Slack export), VTT transcript, Markdown, and text.'); return 'failed' }
    if (file.size > 20 * 1024 * 1024) { setNotice('Files must be 20 MB or smaller.'); return 'failed' }
    const workspaceId = targetWorkspace ?? activeWorkspace
    const inView = workspaceId === activeWorkspace // files filed into another folder are saved but not added to the list on screen
    setBusy(true); setNotice(`Checking “${file.name}”…`)
    const hash = await sha256Hex(file)
    const { data: existingRows, error: existingErr } = await supabase.from('sources').select('id, title, metadata').eq('workspace_id', workspaceId).limit(1000)
    if (existingErr) { setBusy(false); setNotice('Could not check whether this file is already here. Please try again.'); return 'failed' }
    const decision = classifyUpload(existingRows ?? [], file.name, hash)
    if (decision.kind === 'duplicate') { setBusy(false); setNotice(`“${file.name}” is already in this workspace (as “${decision.existing.title}”). Nothing was added.`); return 'skipped' }
    if (decision.kind === 'same-name' && batch) { setBusy(false); setNotice(`Skipped “${file.name}”: a different file with this name is already in the workspace. Upload it on its own to replace it.`); return 'skipped' }
    if (decision.kind === 'same-name' && !replaceConfirmed && !window.confirm(`“${decision.existing.title}” is already in this workspace, and this file is different.\n\nOK: replace it with this new version (its analysis will be re-run).\nCancel: don’t upload.`)) { setBusy(false); setNotice('Upload cancelled.'); return 'skipped' }
    setNotice(`Reading “${file.name}”…`)
    let extracted: { text: string; truncated: boolean; originalChars?: number; aiRead?: boolean }
    try { extracted = await extractText(file) } catch (e) {
      if (e instanceof NeedsVisionError) {
        try {
          const mime = visionMimeFor(file.name)
          if (!mime) throw new Error('We can’t read this kind of file.')
          if (file.size > VISION_MAX_BYTES) throw new Error('Scanned files and images must be 10 MB or smaller.')
          setNotice(`Reading the text in “${file.name}”…`)
          const r = await visionFn({ data: { mime, data: await toBase64(file) } })
          if (r.error) throw new Error(r.error)
          extracted = { ...finalize(`${VISION_LABEL}
${r.text}`), aiRead: true }
        } catch (v) { setBusy(false); setNotice(`“${file.name}”: ${v instanceof Error ? v.message : 'Could not read this file.'}`); return 'failed' }
      } else { setBusy(false); setNotice(e instanceof ExtractError ? `“${file.name}”: ${e.message}` : 'Could not read this file.'); return 'failed' }
    }
    setNotice(`Uploading “${file.name}”…`)
    const path = `${workspaceId}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g, '_')}`
    const { error: upErr } = await supabase.storage.from('sources').upload(path, file, { contentType: file.type || undefined })
    if (upErr) { setBusy(false); setNotice(`Upload failed: ${upErr.message}`); return 'failed' }
    const columns = 'id, title, source_type, status, collection_id, engineering_analysis_status, engineering_summary, metadata'
    const baseMeta = { size: file.size, mime: file.type, ...(extracted.aiRead ? { ai_read: true } : {}), ...(hash ? { content_hash: hash } : {}), ...(extracted.truncated ? { truncated: true, ...(extracted.originalChars ? { original_chars: extracted.originalChars } : {}) } : {}) }
    const longNote = `${extracted.aiRead ? ' (scanned/image text, AI read)' : ''}${extracted.truncated ? ' (very long; only the first part is searchable)' : ''}`

    if (decision.kind === 'same-name') {
      const target = decision.existing
      const { data: old } = await supabase.from('sources').select('file_path').eq('id', target.id).maybeSingle()
      const version = storedVersion(target.metadata) + 1
      const { data, error } = await supabase.from('sources').update({ file_path: path, status: 'ready', error_message: null, content_snippet: extracted.text.slice(0, 2000), content_text: extracted.text, engineering_analysis_status: 'pending', engineering_summary: null, metadata: { ...baseMeta, ...keepAnalysisMeta(target.metadata), version, replaced_at: new Date().toISOString() } }).eq('id', target.id).select(columns).single()
      setBusy(false)
      if (error) { await supabase.storage.from('sources').remove([path]); setNotice(`Could not replace source: ${error.message}`); return 'failed' }
      if (old?.file_path && old.file_path !== path) await supabase.storage.from('sources').remove([old.file_path])
      setSources(list => list.map(x => x.id === target.id ? data : x)); setNotice(`Replaced “${target.title}” with version ${version}${longNote}.`)
      void analyze(target.id)
      return 'added'
    }

    const { data, error } = await supabase.from('sources').insert({ workspace_id: workspaceId, collection_id: inView ? collectionId : null, title: file.name, source_type: 'file', file_path: path, status: 'ready', content_snippet: extracted.text.slice(0, 2000), content_text: extracted.text, metadata: { ...baseMeta, version: 1 } }).select(columns).single()
    setBusy(false)
    if (error) { await supabase.storage.from('sources').remove([path]); setNotice(`Could not save source: ${error.message}`); return 'failed' }
    if (inView) setSources(list => [...list, data])
    holdAnalysis.current.add(data.id)
    setNotice(`Added “${file.name}”${longNote}.`)
    void handleNewFile(data.id, file.name, extracted.text, existingRows ?? [], workspaceId, inView)
    return 'added'
  }

  const reloadSources = async () => {
    const workspaceId = activeWorkspace
    const { data } = await supabase.from('sources').select('id, title, source_type, status, collection_id, engineering_analysis_status, engineering_summary, metadata').eq('workspace_id', workspaceId).order('created_at')
    if (data && currentWorkspace.current === workspaceId) setSources(data)
  }
  /** After the newer file has been read: save what changed and tell the user in one line. */
  const finishRevision = async (workspaceId: string, o: { oldId: string; newId: string; oldTitle: string; newTitle: string; closed: { title: string; severity: string }[] }) => {
    const { data } = await supabase.from('sources').select('engineering_analysis_status').eq('id', o.newId).maybeSingle()
    if (data?.engineering_analysis_status !== 'complete') return
    const line = await recordRevision(supabase, { workspaceId, ...o })
    setNotice(`“${o.newTitle}” replaces “${o.oldTitle}”: ${line} Open Needs attention for details.`); setAlertKey(k => k + 1)
  }
  /** A new file may be the next version of one already here: link it (sure) or ask (unsure), before the conflict check runs. */
  const handleNewFile = async (newId: string, title: string, text: string, existing: { id: string; title: string; metadata: unknown }[], workspaceId: string, inView: boolean) => {
    const go = () => { holdAnalysis.current.delete(newId); return analyze(newId) }
    let guess: RevisionGuess = { kind: 'none' }
    try {
      const ids = AUTO_UPDATES ? revisionCandidates(title, existing) : [], texts = new Map<string, string>()
      if (ids.length) { const { data } = await supabase.from('sources').select('id, content_text').in('id', ids); for (const r of data ?? []) if (r.content_text) texts.set(r.id, r.content_text) }
      if (AUTO_UPDATES) guess = detectRevision(title, existing, text, texts)
    } catch { /* treat it as a new document */ }
    if (guess.kind === 'sure' && guess.newer) {
      const old = guess.target
      try {
        setNotice(`“${title}” looks like the next version of “${old.title}”. Linking them…`)
        const link = await linkRevision(supabase, { oldId: old.id, newId, oldTitle: old.title })
        if (inView) await reloadSources()
        await go()
        await finishRevision(workspaceId, { oldId: old.id, newId, oldTitle: old.title, newTitle: title, closed: link.closed })
      } catch { setNotice(`Could not link “${title}” to “${old.title}”. It was added as its own file.`); void go() }
      return
    }
    if (guess.kind !== 'none' && inView) { setSourcesOpen(false); setRevisionAsks(a => [...a, { newId, newTitle: title, oldId: guess.target.id, oldTitle: guess.target.title, newer: guess.newer, reason: guess.reason }]) }
    void go()
  }
  const answerRevision = async (ask: RevisionAsk, yes: boolean) => {
    setRevisionAsks(a => a.filter(x => x !== ask))
    if (!yes) return
    const [oldId, newId, oldTitle, newTitle] = ask.newer ? [ask.oldId, ask.newId, ask.oldTitle, ask.newTitle] : [ask.newId, ask.oldId, ask.newTitle, ask.oldTitle]
    try {
      await analysisQueue.current // wait for any running check so it cannot add conflicts after they are closed
      const link = await linkRevision(supabase, { oldId, newId, oldTitle })
      await reloadSources()
      await finishRevision(activeWorkspace, { oldId, newId, oldTitle, newTitle, closed: link.closed })
    } catch { setNotice('Could not link these files. Nothing was changed.') }
  }
  /** Reverses an automatic or confirmed link and checks the newer file again on its own. */
  const unlinkVersions = async (src: Source) => {
    const rev = readRevisionMeta(src.metadata), newId = rev.supersedes ? src.id : rev.supersededBy
    if (!newId) return
    try {
      await analysisQueue.current
      if (!await undoRevision(supabase, newId)) return
      await reloadSources(); setNotice('Unlinked. Both files count again; checking for conflicts…'); await analyze(newId)
    } catch { setNotice('Could not unlink these files. Please try again.') }
  }

  // The walkthrough's button is the confirmation to replace the sample spec.
  demoUploadRef.current = file => uploadFile(file, false, true)

  const uploadFiles = async (files: File[], targets?: Map<File, string>) => {
    if (files.length === 1) { await uploadFile(files[0], false, false, targets?.get(files[0])); return }
    const seen = new Set<string>()
    const rows = files.map(f => ({ name: f.name, state: 'waiting' as BatchState }))
    setBatch(rows.map(r => ({ ...r })))
    const counts = { added: 0, skipped: 0, failed: 0 }
    for (const [i, f] of files.entries()) {
      let outcome: 'added' | 'skipped' | 'failed'
      const where = targets?.get(f) ?? activeWorkspace, dupKey = `${where}/${f.name.toLowerCase()}`
      if (seen.has(dupKey)) outcome = 'skipped'
      else { seen.add(dupKey); setBatch(r => r.map((x, j) => j === i ? { ...x, state: 'working' } : x)); outcome = await uploadFile(f, true, false, targets?.get(f)) }
      counts[outcome]++
      setBatch(r => r.map((x, j) => j === i ? { ...x, state: outcome } : x))
    }
    setNotice('') // the progress card shows the result
  }

  /** Downloads the page behind a saved link, stores its text, and analyzes it when new or changed. */
  const loadLink = async (id: string, check = true) => {
    autoFetched.current.add(id)
    setFetchingLink(id)
    setSources(list => list.map(x => x.id === id ? { ...x, status: 'indexing' } : x))
    let result: Awaited<ReturnType<typeof fetchLinkFn>>
    try { result = await fetchLinkFn({ data: { sourceId: id } }) } catch { result = { status: 'failed', error: 'Could not fetch the page. Please try again.', changed: false, chars: 0, title: null } }
    const { data } = await supabase.from('sources').select('id, title, source_type, status, collection_id, engineering_analysis_status, engineering_summary, metadata').eq('id', id).maybeSingle()
    if (data) setSources(list => list.map(x => x.id === id ? data : x))
    setFetchingLink(null)
    if (result.status !== 'ready') { setNotice(result.error ?? 'Could not read this page.'); return }
    setNotice(result.changed ? `Read “${data?.title ?? 'page'}” (${result.chars.toLocaleString()} characters).` : 'The page has not changed since it was last read.')
    if (check && (result.changed || data?.engineering_analysis_status !== 'complete')) void analyze(id)
  }

  loadLinkRef.current = loadLink

  const addLink = async () => {
    let url: URL
    try { url = new URL(linkUrl.trim()); if (!/^https?:$/.test(url.protocol)) throw new Error() } catch { setNotice('Enter a valid http(s) link.'); return }
    setBusy(true)
    const { data: dup } = await supabase.from('sources').select('id, title').eq('workspace_id', activeWorkspace).eq('url', url.toString()).limit(1)
    if (dup && dup.length > 0) { setBusy(false); setNotice(`That link is already in this workspace (as “${dup[0].title}”).`); return }
    const { data, error } = await supabase.from('sources').insert({ workspace_id: activeWorkspace, collection_id: collectionId, title: url.hostname + url.pathname.replace(/\/$/, ''), source_type: 'link', url: url.toString(), status: 'indexing' }).select('id, title, source_type, status, collection_id, engineering_analysis_status, engineering_summary, metadata').single()
    setBusy(false)
    if (error) { setNotice(`Could not add link: ${error.message}`); return }
    setSources(list => [...list, data]); setLinkUrl(''); setLinkOpen(false); setNotice('Link added. Reading the page…')
    void loadLink(data.id)
  }

  const removeSource = async (src: Source) => {
    if (!window.confirm(`Remove “${src.title}”?`)) return
    const { data: row } = await supabase.from('sources').select('file_path').eq('id', src.id).single()
    const { error } = await supabase.from('sources').delete().eq('id', src.id)
    if (error) { setNotice(`Could not remove: ${error.message}`); return }
    if (row?.file_path) await supabase.storage.from('sources').remove([row.file_path])
    setSources(s => s.filter(x => x.id !== src.id)); setNotice(`Removed “${src.title}”.`)
  }

  const openUpload = () => fileInput.current?.click()
  const openUploadFolder = () => folderInput.current?.click()
  /** Where each file belongs: its folder path under the open workspace, creating missing sub-workspaces (any depth). */
  const folderTargets = async (files: File[]): Promise<Map<File, string>> => {
    const out = new Map<File, string>(), made = new Map<string, string>() // folder path -> workspace id
    const childOf = (parent: string, name: string) => workspaces.find(w => w.parent_id === parent && w.name.toLowerCase() === name.toLowerCase())?.id
    for (const f of files) {
      const rel = (f as File & { relDir?: string }).relDir ?? f.webkitRelativePath.split('/').slice(0, -1).join('/')
      const segs = rel.split('/').filter(Boolean)
      let parent = activeWorkspace, key = ''
      for (const seg of segs) {
        key += `/${seg.toLowerCase()}`
        let id = made.get(key) ?? childOf(parent, seg)
        if (!id) id = (await createFolder(seg, parent)) ?? undefined
        if (!id) break // could not create it; the file falls back to the parent folder
        made.set(key, id); parent = id
      }
      out.set(f, parent)
    }
    return out
  }
  /** Files from a folder pick or a connected drive: filed into matching sub-workspaces. */
  const importWithFolders = async (files: File[]) => { await uploadFiles(files, await folderTargets(files)) }
  const uploadFolder = async (picked: File[]) => {
    const usable = picked.filter(f => !f.name.startsWith('.') && isSupported(f.name))
    if (!usable.length) { setNotice('There are no files we can read in that folder.'); return }
    await importWithFolders(usable)
  }
  // Drag-and-drop: dropping files on the chat or the sources panel uses the same multi-file upload path.
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')
  const dropProps = {
    onDragOver: (e: React.DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); if (canEdit && !dragging) setDragging(true) },
    onDragLeave: (e: React.DragEvent) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) setDragging(false) },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault(); setDragging(false)
      if (!canEdit) { setNotice('You can view this workspace, but not add files to it.'); return }
      if (busy || !activeWorkspace) { setNotice('Wait for the current upload to finish, then drop again.'); return }
      const all = Array.from(e.dataTransfer.files)
      const ok = all.filter(f => isSupported(f.name))
      if (all.length > ok.length) setNotice(`Ignored ${all.length - ok.length} unsupported file${all.length - ok.length === 1 ? '' : 's'}. Supported: PDF, DOCX, PPTX, XLSX, CSV/TSV, JSON, VTT, Markdown, text.`)
      if (ok.length) void uploadFiles(ok)
    },
  }
  const closeShare = () => setShareOpen(false)
  const openLink = () => { setLinkOpen(true); setSourcesOpen(true); setRightCollapsed(false) }

  const createWorkspace = async (name: string, parentId: string | null) => {
    if (!user) return
    if (!canNest(workspaces, parentId)) { setNotice('That parent workspace no longer exists.'); return }
    setBusy(true)
    const { data, error } = await supabase.from('workspaces').insert({ owner_id: user.id, name, parent_id: parentId }).select('id, name, parent_id').single()
    setBusy(false)
    if (error) { setNotice(`Could not create workspace: ${error.message}`); return }
    setWorkspaces(w => [...w, data])
    setActiveWorkspace(data.id)
    setNotice(`Workspace “${name}” created.`)
  }

  /** Creates a folder (workspace) for the import flow without switching to it. */
  const createFolder = async (name: string, parentId: string | null): Promise<string | null> => {
    if (!user) return null
    const { data, error } = await supabase.from('workspaces').insert({ owner_id: user.id, name, parent_id: parentId }).select('id, name, parent_id').single()
    if (error) { setNotice(`Could not create folder: ${error.message}`); return null }
    setWorkspaces(w => [...w, data])
    return data.id
  }

  /** Deletes a workspace I own with everything in it: stored files first, then the row (sub-workspaces and their data cascade). */
  const renameWorkspace = async (id: string, name: string) => {
    const { error } = await supabase.from('workspaces').update({ name }).eq('id', id)
    if (error) { setNotice(`Could not rename: ${error.message}`); return }
    setWorkspaces(w => w.map(x => x.id === id ? { ...x, name } : x)); setNotice('Workspace renamed.')
  }

  const deleteWorkspace = async (id: string) => {
    if (!user) return
    const doomed = new Set<string>([id])
    for (let grew = true; grew;) { grew = false; for (const w of workspaces) if (w.parent_id && doomed.has(w.parent_id) && !doomed.has(w.id)) { doomed.add(w.id); grew = true } }
    const name = workspaces.find(w => w.id === id)?.name ?? 'Workspace'
    setBusy(true)
    try {
      const { data: srcs } = await supabase.from('sources').select('file_path').in('workspace_id', [...doomed])
      const paths = (srcs ?? []).flatMap(s => s.file_path ? [s.file_path] : [])
      if (paths.length) await supabase.storage.from('sources').remove(paths)
      const { error } = await supabase.from('workspaces').delete().eq('id', id)
      if (error) { setNotice(`Could not delete “${name}”: ${error.message}`); return }
      const rest = workspaces.filter(w => !doomed.has(w.id))
      setWorkspaces(rest)
      if (doomed.has(activeWorkspace)) setActiveWorkspace(rest.find(w => !w.parent_id)?.id ?? '')
      setNotice(`Deleted “${name}”.`)
    } finally { setBusy(false) }
  }


    catchUpRef.current = async (key: string) => {
      let handled = 0
      try {
        const { connections } = await connectionsApi.list()
        for (const c of connections.filter(x => x.status === 'active' && x.scope.length > 0)) {
          const files = await connectionsApi.syncAndFetch(c.id)
          if (!files.length) continue
          const targets = await folderTargets(files)
          for (const f of files) { const r = await uploadFile(f, false, true, targets.get(f)); if (r === 'added') handled++ }
        }
        localStorage.setItem(key, String(Date.now()))
        setKeptUp({ at: Date.now(), added: handled })
        setNotice(handled > 0 ? `Caught up with your connected apps: ${handled} new or changed ${handled === 1 ? 'file' : 'files'}.` : '')
      } catch { /* a quiet failure: the Connect screen shows what needs attention */ }
    }
  const statusLine = dataLoading ? 'Loading your workspace…' : workspaces.length > 0 ? `Answering from “${workspaces.find(w => w.id === activeWorkspace)?.name ?? 'Personal'}” sources.` : 'Create a workspace to bring your team’s files together.'
  const isLink = (t: string) => t === 'link' || t === 'url'
  const listLoading = dataLoading || (!!activeWorkspace && loadedFor !== activeWorkspace)
  const sourcesPanel = <aside className="ax-glass ax-sources" data-dragging={dragging} aria-label="Files" {...dropProps}>
    <div className="ax-src-head">
      <div className="ax-panel-head"><h2>Files</h2><span className="ax-count lp-mono">{listLoading ? '–' : sources.length}</span><button type="button" className="ax-iconbtn ax-close" aria-label="Close files" onClick={() => setSourcesOpen(false)}><X size={16} aria-hidden="true" /></button></div>
      {keptUp && <p className="ax-kept lp-mono" role="status">Connected apps checked {keptUp.at > Date.now() - 60_000 ? 'just now' : `at ${new Date(keptUp.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}{keptUp.added ? ` · ${keptUp.added} updated` : ''}</p>}
      <label className="ax-search"><Search size={15} aria-hidden="true" /><input aria-label="Search files" placeholder="Search files" value={search} onChange={e => setSearch(e.target.value)} /></label>
      {canEdit && <div className="ax-menu-wrap">
        <button type="button" className="ax-addsrc ax-menu-trigger" aria-haspopup="menu" aria-expanded={menu === 'add'} onClick={() => setMenu(m => m === 'add' ? null : 'add')} disabled={busy}><Plus size={16} aria-hidden="true" /> Add files</button>
        {menu === 'add' && <div className="ax-menu ax-menu-fit" role="menu">
          <button type="button" role="menuitem" title="Accepts PDF, DOCX, PPTX, XLSX, CSV, JSON, VTT, MD, TXT and images" onClick={() => { setMenu(null); openUpload() }}><FilePlus2 size={15} aria-hidden="true" /> Upload file<span className="lp-mono">from your computer</span></button>
          <button type="button" role="menuitem" title="Uploads every supported file inside the folder, including subfolders" onClick={() => { setMenu(null); openUploadFolder() }}><FolderUp size={15} aria-hidden="true" /> Upload folder<span className="lp-mono">all files inside</span></button>
          <button type="button" role="menuitem" onClick={() => { setMenu(null); setLinkOpen(true) }}><Link2 size={15} aria-hidden="true" /> Add link<span className="lp-mono">web page</span></button>
          <button type="button" role="menuitem" onClick={() => { setMenu(null); setConnectOpen(true) }}><Users size={15} aria-hidden="true" /> Add from your apps</button>
        </div>}
      </div>}
      {canEdit && linkOpen && <form className="ax-inline" onSubmit={e => { e.preventDefault(); void addLink() }}>
        <Input aria-label="Link URL" type="url" placeholder="https://…" value={linkUrl} onChange={e => setLinkUrl(e.target.value)} autoFocus />
        <Button type="submit" size="sm" loading={busy}>Add</Button>
      </form>}
    </div>

    {openCount > 0 && <Link to="/radar" search={{ workspace: activeWorkspace }} className="ax-attn-link"><b>{openCount}</b> {openCount === 1 ? 'conflict needs' : 'conflicts need'} a decision <ChevronRight size={14} aria-hidden="true" /></Link>}
    {focusSource && <p className="ax-note">Cited source: <strong>{focusSource}</strong></p>}

    {search.trim().length >= MIN_QUERY_CHARS && <section className="ax-hits" aria-label="Matches in document text" aria-live="polite">
      <p className={`lp-mono ax-hits-head${searchingText ? ' ax-busy' : ''}`}>{textResults?.error ?? (!textResults ? 'Searching document text…' : textResults.groups.length === 0 ? 'No matches in document text.' : `In document text · ${textResults.sourcesMatched} source${textResults.sourcesMatched === 1 ? '' : 's'}`)}{searchingText && textResults ? ' · updating…' : ''}</p>
      {textResults?.groups.map(g => <div key={g.sourceId} className="ax-hit-group">
        <p className="ax-hit-title"><b title={g.title}>{g.title}</b><span className="lp-mono">{g.total} match{g.total === 1 ? '' : 'es'}</span></p>
        {g.hits.map((h, i) => <button type="button" key={i} className="ax-hit" onClick={() => void openEvidence({ id: g.sourceId, title: g.title, kind: g.kind, url: g.url, quote: h.passage.match, location: h.location, passage: h.passage })}>
          {h.location && <i className="ax-cite-loc">{h.location}</i>}<span>{h.passage.before}<mark>{h.passage.match}</mark>{h.passage.after}</span>
        </button>)}
      </div>)}
      {textResults?.truncated && <p className="ax-note">Showing the top results. Narrow the search to see more.</p>}
    </section>}

    <ul className="ax-src-list">
      {listLoading
        ? <li><Rows count={6} label="Loading sources…" /></li>
        : visibleSources.length > 0
        ? visibleSources.map(src => {
            const open = expanded === src.id, ind = sourceIndicator(src, queued.includes(src.id)), rev = readRevisionMeta(src.metadata)
            return <li key={src.id} className="ax-src" data-open={open} data-state={ind.state} data-replaced={rev.supersededBy ? true : undefined}>
              <div className="ax-src-row">
                <button type="button" className="ax-src-main-btn" aria-expanded={open} onClick={() => setExpanded(e => e === src.id ? null : src.id)}>
                  <ChevronRight size={14} className="ax-chev" aria-hidden="true" />
                  <span className="ax-src-icon">{isLink(src.source_type) ? <Link2 size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}</span>
                  <span className="ax-src-title"><b title={src.title}>{src.title}</b>{rev.supersedes && <em className="ax-ver">v{rev.version}</em>}{rev.supersededBy && <em className="ax-ver ax-ver-old">Replaced</em>}</span>
                  <i className="ax-dot" data-status={ind.state} role="img" title={ind.label} aria-label={ind.label} />
                </button>
                <div className="ax-menu-wrap">
                  <button type="button" className="ax-iconbtn ax-menu-trigger" aria-label={`Actions for ${src.title}`} aria-haspopup="menu" aria-expanded={menu === src.id} onClick={() => setMenu(m => m === src.id ? null : src.id)}><Ellipsis size={16} aria-hidden="true" /></button>
                  {menu === src.id && <div className="ax-menu ax-menu-right" role="menu">
                    <button type="button" role="menuitem" onClick={() => { setMenu(null); setPreviewHighlight(null); setPreviewId(src.id) }}><Eye size={15} aria-hidden="true" /> Preview text</button>
                    {canEdit && isLink(src.source_type) && <button type="button" role="menuitem" disabled={fetchingLink === src.id} onClick={() => { setMenu(null); setExpanded(src.id); void loadLink(src.id) }}><RotateCw size={15} aria-hidden="true" /> Re-fetch page</button>}
                    {canEdit && <><button type="button" role="menuitem" disabled={src.status !== 'ready' || analyzing === src.id} onClick={() => { setMenu(null); setExpanded(src.id); void analyze(src.id) }}><RotateCw size={15} aria-hidden="true" /> {src.engineering_analysis_status === 'complete' ? 'Reanalyze' : 'Analyze'}</button>
                    <button type="button" role="menuitem" className="ax-danger" onClick={() => { setMenu(null); void removeSource(src) }}><Trash2 size={15} aria-hidden="true" /> Remove</button></>}
                  </div>}
                </div>
              </div>
              {open && <div className="ax-src-detail">
                <button type="button" className="ax-linkbtn" onClick={() => { setPreviewHighlight(null); setPreviewId(src.id) }}><Eye size={13} aria-hidden="true" /> Preview text</button>
                <p className="lp-mono ax-src-meta">{isLink(src.source_type) ? 'Link' : 'File'} · {ind.label}</p>
                {(rev.supersedes || rev.supersededBy) && <p className="ax-note ax-ver-note">{rev.supersededBy ? 'A newer version of this file is here, so its facts no longer count.' : `This is the next version of “${rev.replacesTitle ?? 'an earlier file'}”, which no longer counts.`} Footprint linked them.{canEdit && <> <button type="button" className="ax-linkbtn" onClick={() => void unlinkVersions(src)}>Not versions of each other</button></>}</p>}
                {src.status === 'ready'
                  ? <SourceEngineering readOnly={!canEdit} sourceId={src.id} status={src.engineering_analysis_status} summary={src.engineering_summary} busy={analyzing === src.id} onReanalyze={() => void analyze(src.id)} defaultOpen />
                  : <p className={`ax-note${isLink(src.source_type) && src.status !== 'error' && src.status !== 'ready' ? ' ax-busy' : ''}`}>{isLink(src.source_type) ? (src.status === 'error' ? 'Could not read this page. Try “Re-fetch page” from the ⋯ menu, or save it as a PDF and upload that.' : 'Reading the page…') : 'We can check this for conflicts once it has readable text.'}</p>}
              </div>}
            </li>
          })
        : <li className="ax-empty"><b>{sources.length > 0 ? 'No file names match.' : 'No sources yet.'}</b><span>{sources.length > 0 ? 'Text matches, if any, are listed above.' : canEdit ? 'Add a file or a link to begin.' : 'An owner or editor can add some.'}</span></li>}
    </ul>

    {canEdit && <details className="ax-manage">
      <summary><SlidersHorizontal size={14} aria-hidden="true" /> Manage<ChevronRight size={14} className="ax-chev" aria-hidden="true" /></summary>
      <div className="ax-manage-body">
        {!AUTO_UPDATES && sources.some(s => s.status === 'ready' && s.engineering_analysis_status === 'pending') && <button type="button" className="ax-wide" onClick={() => void analyzeExisting()} disabled={!!bulk}><RotateCw size={15} aria-hidden="true" /> Check new files</button>}
        <button type="button" className="ax-wide" onClick={() => void analyzeExisting(true)} disabled={!!bulk}><RotateCw size={15} aria-hidden="true" /> Check all files again</button>
        {bulk && <span role="status" className="lp-mono ax-note ax-busy">{bulk}</span>}
      </div>
    </details>}
  </aside>

  return <AppShell workspaces={withAccess(workspaces, access)} value={activeWorkspace} onChange={setActiveWorkspace} onCreate={createWorkspace} onDelete={deleteWorkspace} onRename={renameWorkspace} busy={busy} mode="ask" attention={openCount} email={user.email ?? null} loading={dataLoading} onSources={() => setSourcesOpen(o => !o)} onSignOut={signOut} right={sourcesPanel} rightOpen={sourcesOpen} onRightClose={() => setSourcesOpen(false)} rightCollapsed={rightCollapsed} onToggleRight={() => setRightCollapsed(c => !c)}>
    <main className="ax-chat" ref={mainRef} data-dragging={dragging} {...dropProps}>
      {dragging && canEdit && <div className="ax-dropzone" aria-hidden="true"><span>Drop files to add them to this workspace</span></div>}
      <div className="ax-chat-bar">
        <div className="ax-column ax-chat-bar-inner">
          {myRole === 'viewer' && <span className="sh-viewonly">View only<span> · you can ask questions</span></span>}
          {myRole && <button type="button" className="ax-chat-tool" onClick={() => { setMenu(null); setShareOpen(true) }}><Users size={15} aria-hidden="true" /> {myRole === 'owner' ? 'Share' : 'People'}</button>}
          <button type="button" className="ax-chat-tool" onClick={newChat} disabled={!activeWorkspace || (thread.length === 0 && !conversationId)}><SquarePen size={15} aria-hidden="true" /> New chat</button>
          <div className="ax-menu-wrap">
            <button type="button" className="ax-chat-tool ax-menu-trigger" aria-haspopup="menu" aria-expanded={menu === 'history'} disabled={!activeWorkspace} onClick={() => { const opening = menu !== 'history'; setMenu(opening ? 'history' : null); if (opening) void loadConversations() }}><History size={15} aria-hidden="true" /> History</button>
            {menu === 'history' && <div className="ax-menu ax-history" role="menu" aria-label="Conversation history">
              {historyLoading && conversations.length === 0 && <Rows count={3} icon={false} label="Loading conversations…" />}
              {!historyLoading && conversations.length === 0 && <p className="ax-history-empty">No saved conversations in this workspace yet.</p>}
              {conversations.map(c => <div key={c.id} className="ax-history-row" data-active={c.id === conversationId}>
                <button type="button" role="menuitem" className="ax-history-open" onClick={() => void openConversation(c.id)}><b title={c.title}>{c.title}</b><span>{historyDate(c.updated_at)}</span></button>
                <button type="button" className="ax-history-del" aria-label={`Delete conversation: ${c.title}`} onClick={() => void deleteConversation(c.id)}><Trash2 size={14} aria-hidden="true" /></button>
              </div>)}
            </div>}
          </div>
        </div>
      </div>
      <div className="ax-scroll" data-empty={thread.length === 0}>
        <div className="ax-column">
          {thread.length === 0 && <div className="ax-empty-chat">
            <h1>Ask what your team knows.</h1>
            <p>Ask across every source in this workspace. Answers cite what they used.</p>
            {!listLoading && sources.length === 0 && activeWorkspace && canEdit && <ol className="ax-onboard" aria-label="Getting started">
              <li><b>Add your files</b><span>Upload PDFs, decks, spreadsheets, notes or exports, or add a link.</span><span className="ax-onboard-actions"><button type="button" className="ax-wide" onClick={openUpload}><FilePlus2 size={15} aria-hidden="true" /> Upload files</button><button type="button" className="ax-wide" onClick={openLink}><Link2 size={15} aria-hidden="true" /> Add a link</button></span></li>
              <li><b>Ask</b><span>Ask a question. Answers cite the sources they used.</span></li>
              <li><b>Check Needs attention</b><span>Review conflicts Footprint finds between your documents.</span></li>
            </ol>}
          </div>}
          {thread.map((m, i) => <article key={i} className="ax-turn" ref={i === thread.length - 1 ? lastTurn : undefined} aria-label={`Question ${i + 1}`}>
            <header className="ax-q"><span className="ax-who lp-mono"><i aria-hidden="true" />You</span><h2>{m.question}</h2></header>
            <div className="ax-a">
              <span className="ax-who lp-mono ax-who-ai">Footprint AI</span>
              {m.pending
                ? <div role="status" className="ax-reading"><p>Reading your sources…</p><Lines /></div>
                : <>
                    <div className="ax-prose"><ChatMarkdown text={m.answer} citationCount={m.citations.length} onCite={n => { const c = m.citations[n - 1]; if (c) void openEvidence(c) }} /></div>
                    {m.citations.length > 0 && <details className="ax-cite-details"><summary>Sources ({m.citations.length})</summary><div className="ax-cites" aria-label="Sources cited">
                      {m.citations.map((c, n) => <button type="button" key={c.id} className="ax-cite" title={c.quote || c.title} onClick={() => void openEvidence(c)}><b className="lp-mono">{n + 1}</b>{c.kind === 'link' ? <Link2 size={13} aria-hidden="true" /> : <FileText size={13} aria-hidden="true" />}<span>{c.title}</span>{c.location && <i className="ax-cite-loc">{c.location}</i>}</button>)}
                    </div></details>}
                    {m.partial && <p className="ax-partial" role="note">{m.partial}</p>}
                    <button type="button" className="ax-copy" onClick={() => void navigator.clipboard?.writeText(answerToMarkdown(m.answer, m.citations))}><Copy size={13} aria-hidden="true" /> Copy</button>
                  </>}
            </div>
          </article>)}
        </div>
      </div>
    <div className="ax-toasts" aria-live="polite">
      {revisionAsks[0] && canEdit && (a => <div className="ax-toast ax-revision" role="group" aria-label="Link versions">
        <p><b>Is “{a.newTitle}” {a.newer ? 'a newer version of' : 'an older version of'} “{a.oldTitle}”?</b></p>
        <p className="ax-note">{a.reason} If yes, the older one stops counting and its conflicts close.</p>
        <div className="ax-revision-actions"><Button size="sm" onClick={() => void answerRevision(a, true)}>Yes, link them</Button><Button size="sm" variant="ghost" onClick={() => void answerRevision(a, false)}>No, keep both</Button></div>
      </div>)(revisionAsks[0])}
      {batch.length > 1 && (() => {
        const finished = batch.filter(r => r.state !== 'waiting' && r.state !== 'working').length, active = finished < batch.length
        return <div className="ax-toast ax-batch-card" role="status">
          <div className="ax-toast-head"><b>{active ? `Uploading ${Math.min(finished + 1, batch.length)} of ${batch.length}` : `${batch.filter(r => r.state === 'added').length} added, ${batch.filter(r => r.state === 'skipped').length} skipped, ${batch.filter(r => r.state === 'failed').length} failed`}</b><button type="button" className="ax-notice-x" aria-label="Dismiss upload progress" onClick={() => setBatch([])}><X size={14} aria-hidden="true" /></button></div>
          <div className="ax-bar" aria-hidden="true"><i style={{ width: `${(finished / batch.length) * 100}%` }} /></div>
          <details><summary>Show files{batch.some(r => r.state === 'skipped') ? ' (skipped = duplicate or same name)' : ''}</summary>
            <ul className="ax-batch" aria-label="Upload progress">{batch.map((r, i) => <li key={i} data-state={r.state}><span>{r.name}</span><em>{r.state === 'working' ? 'uploading…' : r.state === 'added' ? 'added' : r.state === 'skipped' ? 'skipped' : r.state === 'failed' ? 'failed' : 'waiting'}</em></li>)}</ul>
          </details>
        </div>
      })()}
      {notice && <p className={`ax-toast ax-dismissible${notice.endsWith('…') ? ' ax-busy' : ''}`} role="status" key={noticeState.id}><span>{notice}</span><button type="button" className="ax-notice-x" aria-label="Dismiss message" onClick={() => setNotice('')}><X size={14} aria-hidden="true" /></button></p>}
    </div>
      <div className="ax-dock" ref={dockRef}>
        <div className="ax-column">
          <PromptBar prefill={prefill} onSend={q => void ask(q)} {...(canEdit ? { onUpload: openUpload, onAddLink: openLink } : {})} asking={asking} onStop={stop} placeholder={asking ? 'Thinking…' : 'Ask your engineering sources…'} />
          <p className="ax-hint lp-mono ax-ai-notice">{AI_NOTICE}</p>
          <p className="ax-hint lp-mono">{statusLine} <span>{prefs.sendWith === 'enter' ? 'Shift + Enter for new line' : 'Ctrl or Cmd + Enter to send'}</span></p>
        </div>
      </div>
    </main>
    <input ref={folderInput} type="file" hidden multiple aria-label="Upload folder" {...{ webkitdirectory: '' }} onChange={e => { const fs = Array.from(e.target.files ?? []); e.target.value = ''; if (fs.length) void uploadFolder(fs) }} />
    <input ref={fileInput} type="file" hidden accept={ACCEPT_ATTR} multiple onChange={e => { const fs = Array.from(e.target.files ?? []); e.target.value = ''; if (fs.length) void uploadFiles(fs) }} />
    <SourcePreview sourceId={previewId} highlight={previewHighlight} onClose={() => { setPreviewId(null); setPreviewHighlight(null) }} />
    {connectOpen && <ConnectSources workspaces={workspaces} rootId={null} createFolder={createFolder} api={connectionsApi} onImport={importWithFolders} returned={connectReturn} onClose={() => setConnectOpen(false)} />}
    {shareOpen && myRole && <ShareDialog workspaceId={activeWorkspace} workspaceName={workspaces.find(w => w.id === activeWorkspace)?.name ?? 'Workspace'} userId={user.id} role={myRole} onClose={closeShare} onLeft={() => window.location.assign('/app')} />}
    <SourceEvidenceDrawer source={evidence?.source ?? null} claims={evidence?.claims ?? []} quote={evidence?.quote} location={evidence?.location ?? null} passage={evidence?.passage ?? null} onViewFull={(id, h) => { setEvidence(null); setPreviewHighlight(h); setPreviewId(id) }} onClose={() => setEvidence(null)} />
  </AppShell>
}


/** Matte prompt bar: Enter sends, Shift+Enter inserts a newline. Send turns into Stop while a request is running. */
const AI_NOTICE = 'Text is sent to an AI provider for analysis. Do not upload export-controlled or confidential data.'

async function toBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

function PromptBar({ prefill, onSend, onUpload, onAddLink, asking, onStop, placeholder }: { prefill: { text: string; n: number } | null; onSend: (q: string) => void; /** Left out for view-only members. */ onUpload?: () => void; onAddLink?: () => void; asking: boolean; onStop: () => void; placeholder: string }) {
  const { user } = useAuth()
  const [{ sendWith }] = useSettings(user?.id)
  const [value, setValue] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (prefill) { setValue(prefill.text); area.current?.focus() } }, [prefill])
  const submit = () => { const q = value.trim(); if (!q || asking) return; onSend(q); setValue('') }
  useEffect(() => { const el = area.current; if (!el) return; el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 180)}px` }, [value])
  return <form className="ax-composer" onSubmit={e => { e.preventDefault(); submit() }}>
    {onUpload && <button type="button" className="ax-iconbtn" aria-label="Upload a file" title="Upload a file" onClick={onUpload}><Paperclip size={18} aria-hidden="true" /></button>}
    {onAddLink && <button type="button" className="ax-iconbtn ax-link-btn" aria-label="Add a link" title="Add a link" onClick={onAddLink}><Link2 size={18} aria-hidden="true" /></button>}
    <textarea ref={area} rows={1} aria-label="Ask your workspace" placeholder={placeholder} value={value} disabled={asking} onChange={e => setValue(e.target.value)} onKeyDown={e => { if (shouldSend(sendWith, e) && !e.nativeEvent.isComposing) { e.preventDefault(); submit() } }} />
    {asking
      ? <button type="button" className="ax-send ax-stop" aria-label="Stop generating" title="Stop generating" onClick={onStop}><Square size={14} fill="currentColor" aria-hidden="true" /></button>
      : <button type="submit" className="ax-send" aria-label="Send question" title="Send question" disabled={!value.trim()}><ArrowUp size={18} aria-hidden="true" /></button>}
  </form>
}
