/** Retry a confirmed temporary provider failure once; never retry a successful or ambiguous request. */
export async function askWithRetry<T extends { error: string | null }>(ask: () => Promise<T>, stillCurrent: () => boolean, pause: () => Promise<void> = () => new Promise(resolve => setTimeout(resolve, 1500))): Promise<T> {
  const first = await ask()
  if (first.error !== 'Gemini is unavailable right now.' || !stillCurrent()) return first
  await pause()
  return stillCurrent() ? ask() : first
}
