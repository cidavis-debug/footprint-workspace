import { MAX_SOURCE_PROMPT_CHARS, MAX_TOTAL_PROMPT_CHARS } from './engineering-data'
import { truncationNotices } from './truncation'

type Row = { metadata: unknown }

/** Per-source character budget the chat prompt uses (mirrors engineeringPrompt). */
const promptBudget = (sources: number) => Math.max(2000, Math.min(MAX_SOURCE_PROMPT_CHARS, Math.floor(MAX_TOTAL_PROMPT_CHARS / Math.max(sources, 1))))

/**
 * Footer such as "Based on partial text for 2 of 5 sources." built only from stored metadata:
 * a source counts as partial when extraction or analysis was cut, or its known length exceeds the chat prompt budget.
 * Returns null when nothing is known to be clipped.
 */
export function partialTextFooter(rows: Row[]): string | null {
  const budget = promptBudget(rows.length)
  const partial = rows.filter(r => {
    if (truncationNotices(r.metadata).length > 0) return true
    const m = r.metadata && typeof r.metadata === 'object' ? r.metadata as Record<string, unknown> : {}
    const t = m['analysis_truncation']
    const chars = t && typeof t === 'object' ? Number((t as Record<string, unknown>)['text_chars']) : NaN
    return Number.isFinite(chars) && chars > budget
  }).length
  return partial ? `Based on partial text for ${partial} of ${rows.length} source${rows.length === 1 ? '' : 's'}. Long files were clipped, so later content may not be reflected.` : null
}
