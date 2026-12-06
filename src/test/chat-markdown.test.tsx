import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ChatMarkdown } from '@/components/chat-markdown'
import { toNumericMarkers } from '@/lib/citation-markers'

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
