/**
 * Replaces model tags such as [S1], [S1][S2] and [S1, S2] with short numeric markers [n].
 * `order` lists source numbers (the N in SN) in the order of the returned citations array, so
 * marker n is the n-th citation chip. Tags not in `order` are removed; source titles are never injected.
 */
export function toNumericMarkers(answer: string, order: number[]): string {
  const index = new Map(order.map((n, i) => [n, i + 1]))
  return answer.replace(/(\s*)((?:\[\s*S\d+(?:\s*,\s*S\d+)*\s*\]\s*)+)/g, (_m, lead: string, group: string) => {
    const seen = new Set<number>()
    for (const tag of group.matchAll(/S(\d+)/g)) {
      const n = index.get(Number(tag[1]))
      if (n) seen.add(n)
    }
    return seen.size ? lead + [...seen].sort((a, b) => a - b).map(n => `[${n}]`).join('') + (/\s$/.test(group) ? ' ' : '') : /\s$/.test(group) ? ' ' : ''
  })
}
