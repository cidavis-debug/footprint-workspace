import { describe, expect, it, vi } from 'vitest'
import { askWithRetry } from '@/lib/ask-retry'

describe('chat retry', () => {
  it('recovers from a temporary Gemini failure without retrying success', async () => {
    const ask = vi.fn().mockResolvedValueOnce({ error: 'Gemini is unavailable right now.' }).mockResolvedValueOnce({ error: null, answer: '24 V vs 12 V' })
    expect(await askWithRetry(ask, () => true, async () => {})).toMatchObject({ error: null, answer: '24 V vs 12 V' })
    expect(ask).toHaveBeenCalledTimes(2)
  })
  it('does not retry other errors or a cancelled question', async () => {
    const ask = vi.fn().mockResolvedValue({ error: 'Gemini rate limit reached. Try again shortly.' })
    await askWithRetry(ask, () => true, async () => {})
    expect(ask).toHaveBeenCalledTimes(1)
    ask.mockResolvedValue({ error: 'Gemini is unavailable right now.' })
    await askWithRetry(ask, () => false, async () => {})
    expect(ask).toHaveBeenCalledTimes(2)
  })
  it('stops after one retry and observes cancellation during the delay', async () => {
    const ask = vi.fn().mockResolvedValue({ error: 'Gemini is unavailable right now.' })
    await askWithRetry(ask, () => true, async () => {})
    expect(ask).toHaveBeenCalledTimes(2)
    let current = true
    await askWithRetry(ask, () => current, async () => { current = false })
    expect(ask).toHaveBeenCalledTimes(3)
  })
})
