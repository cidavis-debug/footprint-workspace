import { createFileRoute } from '@tanstack/react-router'
import { LegalPage } from '@/components/legal-page'
import { pageHead } from '@/components/page-head'
import { PRIVACY_POLICY } from '@/lib/legal-text'

export const Route = createFileRoute('/privacy')({
  head: () => pageHead('Privacy Policy — Footprint AI', 'What Footprint AI collects, how it is used, and how to delete it.'),
  component: () => <LegalPage markdown={PRIVACY_POLICY} />,
})
