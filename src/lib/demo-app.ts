/** The two small hooks /app uses for the demo's "Upload the revised spec" step. */
import { useEffect, type RefObject } from 'react'
import { DEMO_REVISED_SPEC_URL, DEMO_SPEC_FILE } from '@/lib/demo-seed'
import { fetchDemoFile } from '@/lib/demo-start'
import { readDemo, updateDemo, useDemoState } from '@/lib/demo-state'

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
