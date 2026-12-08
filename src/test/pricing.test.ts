import { describe, expect, it } from 'vitest'
import { annualPrice, clampSeats, ONBOARDING_FEE_ONCE, seatFeesPerYear, usd } from '@/lib/pricing'

describe('draft pricing', () => {
  it('matches the worked examples', () => {
    expect([25, 50, 100].map(n => usd(annualPrice(n)))).toEqual(['$27,600', '$48,300', '$89,700'])
    expect([25, 50, 100].map(n => usd(seatFeesPerYear(n)))).toEqual(['$20,700', '$41,400', '$82,800'])
    expect([25, 50, 100].map(n => usd(annualPrice(n) / n))).toEqual(['$1,104', '$966', '$897'])
  })
  it('adds the one-time fee to the first year only', () => {
    expect(usd(annualPrice(50) + ONBOARDING_FEE_ONCE)).toBe('$49,800')
  })
  it('keeps the estimator to whole seats in range', () => {
    expect([clampSeats(0), clampSeats(-5), clampSeats(Number.NaN), clampSeats(12.4), clampSeats(5000)]).toEqual([1, 1, 1, 12, 1000])
  })
})
