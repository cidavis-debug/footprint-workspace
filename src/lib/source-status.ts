export type SourceIndicator = { state: 'analyzing' | 'complete' | 'failed' | 'idle' | 'reading'; label: string }

/** What the dot beside a source shows: spinner while reading or analysis is pending/running, green when analyzed, red when failed. */
export function sourceIndicator(src: { status: string; engineering_analysis_status: string }, queued: boolean): SourceIndicator {
  if (src.status === 'error') return { state: 'failed', label: 'Could not read' }
  if (src.status === 'indexing' || src.status === 'uploading') return { state: 'reading', label: 'Reading…' }
  if (queued || src.engineering_analysis_status === 'processing') return { state: 'analyzing', label: 'Analyzing…' }
  if (src.engineering_analysis_status === 'complete') return { state: 'complete', label: 'Analyzed' }
  if (src.engineering_analysis_status === 'failed') return { state: 'failed', label: 'Analysis failed' }
  return { state: 'idle', label: 'Not analyzed yet' }
}

/** True while something about the list can still change on its own (so the UI should poll). */
export function needsPolling(sources: { status: string; engineering_analysis_status: string }[], queuedCount: number): boolean {
  return queuedCount > 0 || sources.some(s => s.status === 'indexing' || s.status === 'uploading' || s.engineering_analysis_status === 'processing')
}
