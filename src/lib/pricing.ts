/** Draft pricing (a modeled hypothesis): a price per seat, billed annually, plus a platform fee per company. */
export const SEAT_PER_MONTH = 60
export const PLATFORM_FEE_PER_YEAR = 6000
/** Charged once, when a company starts: setup and data loading. Not part of the yearly price. */
export const ONBOARDING_FEE_ONCE = 1500
export const MIN_SEATS = 1
export const MAX_SEATS = 1000

/** Whole seats within the range the estimator accepts; anything unreadable counts as the minimum. */
export function clampSeats(value: number) {
  return Number.isFinite(value) ? Math.min(MAX_SEATS, Math.max(MIN_SEATS, Math.round(value))) : MIN_SEATS
}

export const seatFeesPerYear = (seats: number) => seats * SEAT_PER_MONTH * 12
export const annualPrice = (seats: number) => seatFeesPerYear(seats) + PLATFORM_FEE_PER_YEAR
export const usd = (amount: number) => `$${Math.round(amount).toLocaleString('en-US')}`
