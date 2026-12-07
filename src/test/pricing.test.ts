import { describe, expect, it } from 'vitest'
import { annualPrice, clampSeats, ONBOARDING_FEE_ONCE, seatFeesPerYear, usd } from '@/lib/pricing'

describe('draft pricing', () => {
  it('matches the worked examples', () => {
    expect([25, 50, 100].map(n => usd(annualPrice(n)))).toEqual(['$24,000', '$42,000', '$78,000'])
    expect([25, 50, 100].map(n => usd(seatFeesPerYear(n)))).toEqual(['$18,000', '$36,000', '$72,000'])
    expect([25, 50, 100].map(n => usd(annualPrice(n) / n))).toEqual(['$960', '$840', '$780'])
  })
  it('adds the one-time fee to the first year only', () => {
    expect(usd(annualPrice(50) + ONBOARDING_FEE_ONCE)).toBe('$43,500')
  })
  it('keeps the estimator to whole seats in range', () => {
    expect([clampSeats(0), clampSeats(-5), clampSeats(Number.NaN), clampSeats(12.4), clampSeats(5000)]).toEqual([1, 1, 1, 12, 1000])
  })
})
