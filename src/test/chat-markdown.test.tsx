import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ChatMarkdown } from '@/components/chat-markdown'
import { answerToMarkdown, toNumericMarkers } from '@/lib/citation-markers'

describe('toNumericMarkers', () => {
  it('maps tags to citation positions', () => {
    expect(toNumericMarkers('Main bus is 24 V [S3].', [3, 1])).toBe('Main bus is 24 V [1].')
    expect(toNumericMarkers('Differs [S1][S3].', [3, 1])).toBe('Differs [1][2].')
    expect(toNumericMarkers('Differs [S1, S3].', [3, 1])).toBe('Differs [1][2].')
  })
  it('removes unknown tags and never injects titles', () => {
    expect(toNumericMarkers('Value is 5 [S9].', [1])).toBe('Value is 5.')
    expect(toNumericMarkers('Value [S1] and 5 [S9]', [1])).toBe('Value [1] and 5')
  })
  it('numbers bare tags, including in table cells', () => {
    expect(toNumericMarkers('| Source | Says |\n|---|---|\n| S4 | 1 Mbit/s |\n| S2 | 500 kbit/s |', [2, 4])).toBe('| Source | Says |\n|---|---|\n| [2] | 1 Mbit/s |\n| [1] | 500 kbit/s |')
    expect(toNumericMarkers('Mixed [S1] and S2, also [S1, S2].', [1, 2])).toBe('Mixed [1] and [2], also [1][2].')
  })
  it('drops unknown short tags but leaves other words alone', () => {
    expect(toNumericMarkers('Value 5 S9 here', [1])).toBe('Value 5 here')
    expect(toNumericMarkers('Part S1000 runs at 5 V and 12 V', [1])).toBe('Part S1000 runs at 5 V and 12 V')
  })
  it('dedupes repeated sources in one group', () => {
    expect(toNumericMarkers('x [S2, S2]', [2])).toBe('x [1]')
  })
})

describe('ChatMarkdown', () => {
  it('renders headings, bullets, bold, and clickable chips', () => {
    const onCite = vi.fn()
    render(<ChatMarkdown citationCount={2} onCite={onCite} text={'Bus is **24 V** [1].\n\n## Conflicts\n- First [2]\n- Second'} />)
    expect(screen.getByRole('heading', { name: 'Conflicts' })).toBeTruthy()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(screen.getByText('24 V').tagName).toBe('STRONG')
    fireEvent.click(screen.getByRole('button', { name: 'Open source 2' }))
    expect(onCite).toHaveBeenCalledWith(2)
  })
  it('renders chips inside table cells', () => {
    render(<ChatMarkdown citationCount={2} onCite={() => {}} text={['| Source | Says |', '|---|---|', '| [2] | **1 Mbit/s** |'].join('\n')} />)
    expect(screen.getByRole('button', { name: 'Open source 2' }).closest('td')).toBeTruthy()
  })
  it('renders tables and leaves out-of-range markers as text', () => {
    const { container } = render(<ChatMarkdown citationCount={1} onCite={() => {}} text={'| Source | Says |\n|---|---|\n| Req [1] | **24 V** |\n| Old [7] | 12 V |'} />)
    expect(container.querySelectorAll('th')).toHaveLength(2)
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2)
    expect(container.textContent).toContain('[7]')
  })
  it('renders old plain-text answers as paragraphs and never injects HTML', () => {
    const { container } = render(<ChatMarkdown citationCount={0} onCite={() => {}} text={'Plain answer.\n\nSecond <b>para</b>'} />)
    expect(container.querySelectorAll('p')).toHaveLength(2)
    expect(container.querySelector('b')).toBeNull()
  })
})

describe('answerToMarkdown', () => {
  it('appends a numbered Sources list matching the markers', () => {
    expect(answerToMarkdown('Bus is **12 V** [1][2].', [{ title: 'Requirements', location: 'Page 2' }, { title: 'Review deck', location: null, url: 'https://x.test/d' }])).toBe(['Bus is **12 V** [1][2].', '', 'Sources:', '1. Requirements (Page 2)', '2. Review deck - https://x.test/d'].join('\n'))
  })
  it('returns the answer unchanged without citations', () => {
    expect(answerToMarkdown('Nothing found.', [])).toBe('Nothing found.')
  })
})
