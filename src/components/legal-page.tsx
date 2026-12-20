import type { ReactNode } from 'react'
import { SiteLayout } from '@/components/site-layout'

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g
  let last = 0, m: RegExpExecArray | null, i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    if (m[1] !== undefined) out.push(<strong key={i++}>{m[1]}</strong>)
    else if (/^(https:\/\/|\/)/.test(m[3]!)) out.push(<a key={i++} href={m[3]} {...(m[3]!.startsWith('http') ? { rel: 'noopener noreferrer', target: '_blank' } : {})}>{m[2]}</a>)
    else out.push(m[0])
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** Renders the small Markdown subset used by the legal text. No HTML is injected. */
export function LegalPage({ markdown }: { markdown: string }) {
  const blocks: ReactNode[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  const flush = () => {
    if (!list) return
    const items = list.items.map((t, i) => <li key={i}>{inline(t)}</li>)
    blocks.push(list.ordered ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>)
    list = null
  }
  for (const raw of markdown.split('\n')) {
    const line = raw.trimEnd()
    const bullet = /^- (.*)/.exec(line), num = /^\d+\.\s+(.*)/.exec(line)
    if (bullet || num) {
      const ordered = !!num
      if (list && list.ordered !== ordered) flush()
      list ??= { ordered, items: [] }
      list.items.push((bullet ?? num)![1]!)
      continue
    }
    flush()
    if (!line.trim()) continue
    const h = /^(#{1,2})\s+(.*)/.exec(line)
    if (h) blocks.push(h[1] === '#' ? <h1 key={blocks.length}>{h[2]}</h1> : <h2 key={blocks.length}>{h[2]}</h2>)
    else blocks.push(<p key={blocks.length}>{inline(line)}</p>)
  }
  flush()
  return <SiteLayout><main className="site-width"><article className="simple-page legal-page">{blocks}</article></main></SiteLayout>
}
