/**
 * Creates a fresh demo: a new anonymous Supabase user, one workspace, the ten Atlas files and their pre-computed
 * analysis. Everything is written with that user's own row level security rights. No AI calls are made here.
 *
 * Cleanup: anonymous users and their rows and files are NOT removed automatically. Purge them periodically from the
 * Supabase dashboard (see DEMO_MODE.md).
 */
import { supabase } from '@/integrations/supabase/client'
import { extractText } from '@/lib/extract-text'
import { sha256Hex } from '@/lib/upload-dedupe'
import { DEMO_ALERTS, DEMO_BASE_URL, DEMO_BRANCHES, DEMO_SOURCES, DEMO_WORKSPACE_NAME, type DemoBranch, type DemoSource } from '@/lib/demo-seed'
import { beginDemo, clearDemo } from '@/lib/demo-state'
import { retryResult, withRetry } from '@/lib/resilient'
import type { TablesInsert } from '@/integrations/supabase/types'

export class DemoSignInError extends Error {}
export type DemoProgress = { done: number; total: number; label: string }

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

export async function fetchDemoFile(url: string): Promise<File> {
  const res = await withRetry(() => fetch(url))
  // A missing static file can come back as the app's HTML page with status 200.
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new Error(`Could not load demo file ${url}`)
  const name = url.split('/').pop() ?? 'file'
  return new File([await res.blob()], name, { type: MIME[name.split('.').pop() ?? ''] ?? '' })
}

const textHash = async (text: string) => sha256Hex(new Blob([text]))

/**
 * Deletes what the current demo visitor created: stored files, then workspaces (rows cascade, chats included).
 * Does nothing unless the session is anonymous. Best effort: it never blocks leaving or restarting the demo, and
 * visitors who just close the tab are not covered.
 */
export async function discardDemoData(): Promise<void> {
  try {
    const { data } = await supabase.auth.getSession()
    const user = data.session?.user
    if (user?.is_anonymous !== true) return
    const { data: workspaces } = await supabase.from('workspaces').select('id').eq('owner_id', user.id)
    const ids = (workspaces ?? []).map(w => w.id)
    // All files first: storage access depends on the workspace still existing, and deleting a parent takes its
    // sub-workspaces (and their source rows) with it.
    for (const id of ids) {
      const { data: sources } = await supabase.from('sources').select('file_path').eq('workspace_id', id)
      const paths = (sources ?? []).flatMap(s => s.file_path ? [s.file_path] : [])
      if (paths.length) await supabase.storage.from('sources').remove(paths)
    }
    for (const id of ids) await supabase.from('workspaces').delete().eq('id', id).eq('owner_id', user.id)
  } catch { /* leftovers are covered by the periodic purge in DEMO_MODE.md */ }
}

const countFiles = (branches: DemoBranch[]): number => branches.reduce((n, b) => n + b.files.length + countFiles(b.children ?? []), 0)

type Prepared = { source: DemoSource; file: File; text: string; contentHash: string | null; analyzedHash: string | null }

async function createWorkspace(userId: string, name: string, parentId: string | null) {
  const { data: workspace, error } = await retryResult(() => supabase.from('workspaces').insert({ owner_id: userId, name, parent_id: parentId }).select('id').single())
  if (error || !workspace) throw new Error(error?.message ?? 'Could not create the demo workspace.')
  const { data: collections } = await supabase.from('collections').select('id').eq('workspace_id', workspace.id).order('created_at')
  return { workspaceId: workspace.id, collectionId: collections?.[0]?.id ?? null }
}

/** Uploads one prepared file into a workspace and returns its claim rows (not yet inserted). */
async function addSource({ workspaceId, collectionId }: { workspaceId: string; collectionId: string | null }, { source, file, text, contentHash, analyzedHash }: Prepared) {
  const path = `${workspaceId}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g, '_')}`
  const { error: upError } = await retryResult(() => supabase.storage.from('sources').upload(path, file, { contentType: file.type || undefined, upsert: true }))
  if (upError) throw new Error(upError.message)
  const { data: row, error } = await retryResult(() => supabase.from('sources').insert({
    workspace_id: workspaceId, collection_id: collectionId, title: file.name, source_type: 'file', file_path: path, status: 'ready',
    content_snippet: text.slice(0, 2000), content_text: text,
    engineering_analysis_status: 'complete', engineering_summary: source.summary,
    metadata: { size: file.size, mime: file.type, ...(contentHash ? { content_hash: contentHash } : {}), version: 1, ...(analyzedHash ? { analyzed_hash: analyzedHash } : {}), analysis_version: 1 },
  }).select('id').single())
  if (error || !row) throw new Error(error?.message ?? `Could not save ${file.name}.`)
  return source.claims.map(({ key, ...claim }) => ({ key, row: { ...claim, id: crypto.randomUUID(), workspace_id: workspaceId, source_id: row.id } }))
}

/** Shows the sample hierarchy already opened out in the workspace tree. Display preference only. */
function openTree(ids: string[]) {
  try {
    const saved = JSON.parse(localStorage.getItem('fp-ws-expanded') ?? '[]')
    localStorage.setItem('fp-ws-expanded', JSON.stringify([...(Array.isArray(saved) ? saved : []), ...ids]))
    localStorage.setItem('fp-left-collapsed', '0')
  } catch { /* private mode: the visitor can open it by hand */ }
}

/** Replaces any session in this browser with a new anonymous one. The caller must confirm first for real accounts. */
export async function startDemo(onProgress: (p: DemoProgress) => void): Promise<{ workspaceId: string }> {
  const total = DEMO_SOURCES.length + countFiles(DEMO_BRANCHES)
  let done = 0
  const step = (label: string) => onProgress({ done: done++, total, label })
  onProgress({ done: 0, total, label: 'Opening a guest session…' })
  const { data: current } = await supabase.auth.getSession()
  await discardDemoData()
  if (current.session) await supabase.auth.signOut({ scope: 'local' })
  clearDemo()

  const { data: auth, error: authError } = await retryResult(() => supabase.auth.signInAnonymously(), { tries: 5, baseMs: 600 }).catch(e => ({ data: { user: null, session: null }, error: e instanceof Error ? e : new Error(String(e)) }))
  if (authError || !auth.user) throw new DemoSignInError(authError?.message ?? 'Anonymous sign-in failed.')
  const userId = auth.user.id

  const main = await createWorkspace(userId, DEMO_WORKSPACE_NAME, null)
  const prepared = new Map<string, Prepared>()
  const claimIds = new Map<string, string>()
  const claimRows: TablesInsert<'engineering_claims'>[] = []
  for (const source of DEMO_SOURCES) {
    step(`Reading ${source.file}`)
    const file = await fetchDemoFile(`${DEMO_BASE_URL}${source.file}`)
    const extracted = await extractText(file)
    const [contentHash, analyzedHash] = await Promise.all([sha256Hex(file), textHash(extracted.text)])
    const item = { source, file, text: extracted.text, contentHash, analyzedHash }
    prepared.set(source.file, item)
    for (const { key, row } of await addSource(main, item)) {
      claimIds.set(key, row.id)
      claimRows.push(row)
    }
  }

  const parents: string[] = [main.workspaceId]
  let firstBranch: string | undefined
  const addBranches = async (branches: DemoBranch[], parentId: string) => {
    for (const branch of branches) {
      const ws = await createWorkspace(userId, branch.name, parentId)
      firstBranch ??= ws.workspaceId
      if (branch.children) parents.push(ws.workspaceId)
      for (const name of branch.files) {
        step(`Setting up ${branch.name}`)
        claimRows.push(...(await addSource(ws, prepared.get(name)!)).map(c => c.row))
      }
      await addBranches(branch.children ?? [], ws.workspaceId)
    }
  }
  await addBranches(DEMO_BRANCHES, main.workspaceId)

  onProgress({ done: total, total, label: 'Loading the prepared claims and alerts…' })
  const { error: claimError } = await retryResult(() => supabase.from('engineering_claims').insert(claimRows))
  if (claimError) throw new Error(claimError.message)
  const alertRows = DEMO_ALERTS.map(({ new_claim, related_claim, ...alert }) => ({
    ...alert, workspace_id: main.workspaceId, new_claim_id: claimIds.get(new_claim)!, related_claim_id: related_claim ? claimIds.get(related_claim)! : null,
  }))
  const { error: alertError } = await retryResult(() => supabase.from('engineering_alerts').insert(alertRows))
  if (alertError) throw new Error(alertError.message)

  openTree(parents)
  beginDemo(userId, main.workspaceId, firstBranch)
  return { workspaceId: main.workspaceId }
}
