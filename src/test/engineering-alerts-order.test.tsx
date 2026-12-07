import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const rows = [
  { id: 'l', alert_type: 'x', severity: 'low', title: 'Low one', summary: '', status: 'open', new_claim_id: 'a', related_claim_id: null },
  { id: 'h', alert_type: 'x', severity: 'high', title: 'High one', summary: '', status: 'open', new_claim_id: 'a', related_claim_id: null },
  { id: 'm', alert_type: 'x', severity: 'medium', title: 'Medium one', summary: '', status: 'open', new_claim_id: 'a', related_claim_id: null },
]

vi.mock('@/integrations/supabase/client', () => {
  const chain: Record<string, unknown> = {}
  chain.select = () => chain; chain.eq = () => chain
  chain.order = () => Promise.resolve({ data: rows, error: null })
  return { supabase: { from: () => chain } }
})

import { EngineeringAlerts } from '@/components/engineering-context'

describe('EngineeringAlerts (sidebar "Engineering review suggestions")', () => {
  it('lists High, then Medium, then Low even when the query returns them unsorted', async () => {
    const { container } = render(<EngineeringAlerts workspaceId="w" refreshKey={0} />)
    await waitFor(() => expect(screen.getByText(/Engineering review suggestions \(3\)/)).toBeTruthy())
    const titles = Array.from(container.querySelectorAll('strong')).map(n => n.textContent)
    expect(titles).toEqual(['High one', 'Medium one', 'Low one'])
  })
})
