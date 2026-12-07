/** The small hooks /app uses so the walkthrough can switch workspace and upload the revised spec. */
import { useEffect, type RefObject } from 'react'
import { DEMO_REVISED_SPEC_URL, DEMO_SPEC_FILE } from '@/lib/demo-seed'
import { fetchDemoFile } from '@/lib/demo-start'
import { readDemo, updateDemo, useDemoState } from '@/lib/demo-state'

/** Switches /app to the workspace the walkthrough asked for. The URL alone is not enough: picking a workspace in the tree leaves it unchanged. */
export function useDemoWorkspace({ enabled, ids, go }: { enabled: boolean; ids: string[]; go: (id: string) => void }) {
  const demo = useDemoState()
  const target = enabled && demo?.goto && ids.includes(demo.goto) ? demo.goto : null
  useEffect(() => {
    if (!target) return
    updateDemo({ goto: undefined })
    go(target)
  }, [target]) // eslint-disable-line react-hooks/exhaustive-deps
}

export type DemoUploadFn = (file: File) => Promise<'added' | 'skipped' | 'failed'>

/** When the walkthrough asks for it, feeds the revised spec through the page's own upload/replace path. */
export function useDemoUpload({ enabled, workspaceId, ready, upload }: { enabled: boolean; workspaceId: string; ready: boolean; upload: RefObject<DemoUploadFn | null> }) {
  const demo = useDemoState()
  const wanted = enabled && ready && demo?.upload === 'requested' && demo.workspaceId === workspaceId
  useEffect(() => {
    if (!wanted || readDemo()?.upload !== 'requested') return
    updateDemo({ upload: 'uploading' })
    void (async () => {
      try {
        const file = await fetchDemoFile(DEMO_REVISED_SPEC_URL)
        const outcome = await upload.current?.(file)
        // 'added' means the live analysis is now running. 'skipped' means the file is already there from an earlier
        // attempt whose result we cannot vouch for (the button is disabled after a success), so don't claim success.
        updateDemo({ upload: outcome === 'added' ? 'analyzing' : 'failed' })
      } catch { updateDemo({ upload: 'failed' }) }
    })()
  }, [wanted, upload])
}

/** Records how the live analysis of the revised spec ended, so the walkthrough can say so. */
export function reportDemoAnalysis(title: string | undefined, status: string) {
  if (title === DEMO_SPEC_FILE && readDemo()?.upload === 'analyzing') updateDemo({ upload: status === 'complete' ? 'done' : 'failed' })
}
