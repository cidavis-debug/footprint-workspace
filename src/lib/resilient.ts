/**
 * Retry helper for the demo's backend calls. A browser reports any dropped, blocked or slow request as the same
 * "Failed to fetch", so the demo retries those a few times with backoff before it gives up and shows the bundled preview.
 */
const TRANSIENT = /failed to fetch|networkerror|network request failed|load failed|fetch failed|timed? ?out|timeout|aborted|temporarily|unavailable|bad gateway|gateway|overloaded|5\d\d\b|retryable/i

export function isTransient(e: unknown): boolean {
  if (e && typeof e === 'object') {
    const name = (e as { name?: unknown }).name
    if (typeof name === 'string' && /retryable|fetch/i.test(name)) return true
    const status = (e as { status?: unknown }).status
    if (typeof status === 'number' && (status >= 500 || status === 0 || status === 429)) return true
  }
  return TRANSIENT.test(e instanceof Error ? e.message : String(e ?? ''))
}

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

/** Runs `fn`, retrying transient failures (not logic errors) with exponential backoff. Rethrows the last error. */
export async function withRetry<T>(fn: () => Promise<T>, { tries = 4, baseMs = 500 }: { tries?: number; baseMs?: number } = {}): Promise<T> {
  let last: unknown
  for (let i = 0; i < tries; i++) {
    try { return await fn() } catch (e) {
      last = e
      if (i === tries - 1 || !isTransient(e)) break
      await sleep(baseMs * 2 ** i)
    }
  }
  throw last
}

/** Supabase returns `{ error }` instead of throwing; a transient one is thrown so withRetry retries it, a real one is returned. */
export async function retryResult<T extends { error: { message: string; status?: number } | null }>(fn: () => PromiseLike<T>, opts?: { tries?: number; baseMs?: number }): Promise<T> {
  return withRetry(async () => {
    const r = await fn()
    if (r.error && isTransient(Object.assign(new Error(r.error.message), { status: r.error.status }))) throw Object.assign(new Error(r.error.message), { status: r.error.status })
    return r
  }, opts)
}
