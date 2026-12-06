import { describe, expect, it } from 'vitest'
import { partialTextFooter } from '@/lib/chat-partial'

describe('partialTextFooter', () => {
  it('is null when nothing was clipped', () => {
    expect(partialTextFooter([{ metadata: { size: 10 } }, { metadata: null }])).toBeNull()
    expect(partialTextFooter([])).toBeNull()
  })
  it('counts sources with extraction or analysis truncation', () => {
    const rows = [
      { metadata: { truncated: true, original_chars: 300000 } },
      { metadata: { analysis_truncation: { text_chars: 90000, analyzed_chars: 60000, claims_found: 3, claims_kept: 3 } } },
      { metadata: {} }, { metadata: {} }, { metadata: undefined },
    ]
    expect(partialTextFooter(rows)).toMatch(/^Based on partial text for 2 of 5 sources\./)
  })
  it('counts a long source that exceeds the chat budget', () => {
    expect(partialTextFooter([{ metadata: { analysis_truncation: { text_chars: 61000, analyzed_chars: 60000, claims_found: 1, claims_kept: 1 } } }])).toMatch(/1 of 1 source\./)
  })
})
