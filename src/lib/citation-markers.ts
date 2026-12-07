/**
 * Replaces model tags such as [S1], [S1][S2] and [S1, S2] with short numeric markers [n].
 * `order` lists source numbers (the N in SN) in the order of the returned citations array, so
 * marker n is the n-th citation chip. Tags not in `order` are removed; source titles are never injected.
 */
export function toNumericMarkers(answer: string, order: number[]): string {
  const index = new Map(order.map((n, i) => [n, i + 1]))
  const marked = answer.replace(/(\s*)((?:\[\s*S\d+(?:\s*,\s*S\d+)*\s*\]\s*)+)/g, (_m, lead: string, group: string) => {
    const seen = new Set<number>()
    for (const tag of group.matchAll(/S(\d+)/g)) {
      const n = index.get(Number(tag[1]))
      if (n) seen.add(n)
    }
    return seen.size ? lead + [...seen].sort((a, b) => a - b).map(n => `[${n}]`).join('') + (/\s$/.test(group) ? ' ' : '') : /\s$/.test(group) ? ' ' : ''
  })
  // Models also write bare tags (S2), e.g. alone in a table cell. Known tags become [n]; unknown 1-2 digit tags are dropped; longer tokens such as S1000 are left alone.
  return marked.replace(/(\s*)\bS(\d+)\b/g, (m, lead: string, n: string) => {
    const i = index.get(Number(n))
    if (i) return `${lead}[${i}]`
    return n.length <= 2 ? (/\|/.test(lead) ? lead : '') : m
  })
}

/** Answer Markdown plus a numbered Sources list whose numbers match the [n] markers. */
export function answerToMarkdown(answer: string, citations: { title: string; location?: string | null; url?: string | null }[]): string {
  if (!citations.length) return answer
  const lines = citations.map((c, i) => `${i + 1}. ${c.title}${c.location ? ` (${c.location})` : ''}${c.url ? ` - ${c.url}` : ''}`)
  return [answer.trimEnd(), '', 'Sources:', ...lines].join('\n')
}
