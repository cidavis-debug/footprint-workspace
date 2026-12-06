import { Fragment, type ReactNode } from 'react'

/** Tiny safe Markdown renderer for chat answers: headings, bullets, bold, tables and [n] citation chips. Builds React nodes only (no HTML injection). */
type Props = { text: string; citationCount: number; onCite: (n: number) => void }

const splitRow = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim())
const isSeparator = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.includes('-')

function inline(text: string, props: Props, key: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /\*\*([^*]+)\*\*|\[(\d{1,2})\]/g
  let last = 0, m: RegExpExecArray | null, i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    if (m[1] !== undefined) out.push(<strong key={`${key}-${i++}`}>{m[1]}</strong>)
    else {
      const n = Number(m[2])
      if (n >= 1 && n <= props.citationCount) out.push(<button type="button" key={`${key}-${i++}`} className="ax-chip lp-mono" aria-label={`Open source ${n}`} onClick={() => props.onCite(n)}>{n}</button>)
      else out.push(m[0])
    }
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function ChatMarkdown(props: Props) {
  const lines = props.text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let para: string[] = [], bullets: string[] = []
  const flush = () => {
    const k = blocks.length
    if (para.length) { blocks.push(<p key={k}>{inline(para.join(' '), props, `p${k}`)}</p>); para = [] }
    if (bullets.length) { blocks.push(<ul key={k} className="ax-md-list">{bullets.map((b, j) => <li key={j}>{inline(b, props, `l${k}-${j}`)}</li>)}</ul>); bullets = [] }
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], t = line.trim()
    if (!t) { flush(); continue }
    const h = /^(#{1,4})\s+(.+)$/.exec(t)
    if (h) { flush(); blocks.push(<h3 key={blocks.length} className="ax-md-h">{inline(h[2], props, `h${blocks.length}`)}</h3>); continue }
    if (t.startsWith('|') && i + 1 < lines.length && isSeparator(lines[i + 1])) {
      flush()
      const head = splitRow(t), rows: string[][] = []
      for (i += 2; i < lines.length && lines[i].trim().startsWith('|'); i++) rows.push(splitRow(lines[i]))
      i--
      const k = blocks.length
      blocks.push(<div key={k} className="ax-md-table"><table><thead><tr>{head.map((c, j) => <th key={j}>{inline(c, props, `th${k}-${j}`)}</th>)}</tr></thead><tbody>{rows.map((r, j) => <tr key={j}>{r.map((c, x) => <td key={x}>{inline(c, props, `td${k}-${j}-${x}`)}</td>)}</tr>)}</tbody></table></div>)
      continue
    }
    const b = /^[-*•]\s+(.+)$/.exec(t)
    if (b) { if (para.length) flush(); bullets.push(b[1]); continue }
    if (bullets.length) flush()
    para.push(t)
  }
  flush()
  return <Fragment>{blocks}</Fragment>
}
