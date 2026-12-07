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
import { DEMO_ALERTS, DEMO_BASE_URL, DEMO_SOURCES, DEMO_WORKSPACE_NAME } from '@/lib/demo-seed'
import { beginDemo, clearDemo } from '@/lib/demo-state'

export class DemoSignInError extends Error {}
export type DemoProgress = { done: number; total: number; label: string }

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

export async function fetchDemoFile(url: string): Promise<File> {
  const res = await fetch(url)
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
    for (const { id } of workspaces ?? []) {
      const { data: sources } = await supabase.from('sources').select('file_path').eq('workspace_id', id)
      const paths = (sources ?? []).flatMap(s => s.file_path ? [s.file_path] : [])
      // Files first: storage access depends on the workspace still existing.
      if (paths.length) await supabase.storage.from('sources').remove(paths)
      await supabase.from('workspaces').delete().eq('id', id).eq('owner_id', user.id)
    }
  } catch { /* leftovers are covered by the periodic purge in DEMO_MODE.md */ }
}

/** Replaces any session in this browser with a new anonymous one. The caller must confirm first for real accounts. */
export async function startDemo(onProgress: (p: DemoProgress) => void): Promise<{ workspaceId: string }> {
  const total = DEMO_SOURCES.length
  onProgress({ done: 0, total, label: 'Opening a throwaway session…' })
  const { data: current } = await supabase.auth.getSession()
  await discardDemoData()
  if (current.session) await supabase.auth.signOut({ scope: 'local' })
  clearDemo()

  const { data: auth, error: authError } = await supabase.auth.signInAnonymously()
  if (authError || !auth.user) throw new DemoSignInError(authError?.message ?? 'Anonymous sign-in failed.')
  const userId = auth.user.id

  const { data: workspace, error: wsError } = await supabase.from('workspaces').insert({ owner_id: userId, name: DEMO_WORKSPACE_NAME, parent_id: null }).select('id').single()
  if (wsError || !workspace) throw new Error(wsError?.message ?? 'Could not create the demo workspace.')
  const workspaceId = workspace.id
  const { data: collections } = await supabase.from('collections').select('id').eq('workspace_id', workspaceId).order('created_at')
  const collectionId = collections?.[0]?.id ?? null

  const claimIds = new Map<string, string>()
  const claimRows = []
  for (const [i, source] of DEMO_SOURCES.entries()) {
    onProgress({ done: i, total, label: `Reading ${source.file}` })
    const file = await fetchDemoFile(`${DEMO_BASE_URL}${source.file}`)
    const extracted = await extractText(file)
    const path = `${workspaceId}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g, '_')}`
    const { error: upError } = await supabase.storage.from('sources').upload(path, file, { contentType: file.type || undefined })
    if (upError) throw new Error(upError.message)
    const [contentHash, analyzedHash] = await Promise.all([sha256Hex(file), textHash(extracted.text)])
    const { data: row, error } = await supabase.from('sources').insert({
      workspace_id: workspaceId, collection_id: collectionId, title: file.name, source_type: 'file', file_path: path, status: 'ready',
      content_snippet: extracted.text.slice(0, 2000), content_text: extracted.text,
      engineering_analysis_status: 'complete', engineering_summary: source.summary,
      metadata: { size: file.size, mime: file.type, ...(contentHash ? { content_hash: contentHash } : {}), version: 1, ...(analyzedHash ? { analyzed_hash: analyzedHash } : {}), analysis_version: 1 },
    }).select('id').single()
    if (error || !row) throw new Error(error?.message ?? `Could not save ${file.name}.`)
    for (const { key, ...claim } of source.claims) {
      const id = crypto.randomUUID()
      claimIds.set(key, id)
      claimRows.push({ ...claim, id, workspace_id: workspaceId, source_id: row.id })
    }
  }

  onProgress({ done: total, total, label: 'Analyzing: loading the prepared engineering claims and alerts…' })
  const { error: claimError } = await supabase.from('engineering_claims').insert(claimRows)
  if (claimError) throw new Error(claimError.message)
  const { error: alertError } = await supabase.from('engineering_alerts').insert(DEMO_ALERTS.map(({ new_claim, related_claim, ...alert }) => ({
    ...alert, workspace_id: workspaceId, new_claim_id: claimIds.get(new_claim)!, related_claim_id: related_claim ? claimIds.get(related_claim)! : null,
  })))
  if (alertError) throw new Error(alertError.message)

  beginDemo(userId, workspaceId)
  return { workspaceId }
}
