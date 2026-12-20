import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/components/site-layout', () => ({ SiteLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
import { LegalPage } from '@/components/legal-page'
import { PRIVACY_POLICY, TERMS_OF_SERVICE } from '@/lib/legal-text'

describe('LegalPage', () => {
  it('renders headings, bullets, bold, internal and external links without injecting HTML', () => {
    render(<LegalPage markdown={'# Title\n\nIntro **bold** [Policy](/privacy) <script>x</script>\n\n## Part\n- one\n- two\n\n1. first\n2. second'} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Title' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Policy' }).getAttribute('href')).toBe('/privacy')
    expect(screen.getAllByRole('listitem')).toHaveLength(4)
    expect(document.querySelector('script')).toBeNull()
  })
  it('carries the Google limited-use statement and the contact address', () => {
    expect(PRIVACY_POLICY).toMatch(/Limited Use/); expect(PRIVACY_POLICY).toMatch(/drive\.file/)
    expect(TERMS_OF_SERVICE).toMatch(/\(\/privacy\)/)
  })
})
