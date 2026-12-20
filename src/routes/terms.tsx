import { createFileRoute } from '@tanstack/react-router'
import { LegalPage } from '@/components/legal-page'
import { pageHead } from '@/components/page-head'
import { TERMS_OF_SERVICE } from '@/lib/legal-text'

export const Route = createFileRoute('/terms')({
  head: () => pageHead('Terms of Service — Footprint AI', 'The terms for using Footprint AI.'),
  component: () => <LegalPage markdown={TERMS_OF_SERVICE} />,
})
