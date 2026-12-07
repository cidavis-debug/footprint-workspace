/** Browser-side text extraction for uploaded files. Output carries location markers ([Page 3], [Slide 2], [Sheet: BOM]) so citations can point somewhere. */

export const MAX_TEXT_CHARS = 200_000
export const SUPPORTED_EXTENSIONS = ['pdf', 'docx', 'pptx', 'xlsx', 'csv', 'tsv', 'json', 'vtt', 'md', 'markdown', 'txt', 'png', 'jpg', 'jpeg', 'webp'] as const
export const ACCEPT_ATTR = '.pdf,.docx,.pptx,.xlsx,.csv,.tsv,.json,.vtt,.md,.markdown,.txt,.png,.jpg,.jpeg,.webp'

export type ExtractResult = { text: string; truncated: boolean; originalChars?: number }

export class ExtractError extends Error {}
/** The file has no extractable text (image or scanned PDF); the caller may offer AI reading. */
export class NeedsVisionError extends ExtractError {}

export function fileExtension(name: string): string {
  return name.split('.').pop()?.toLowerCase() ?? ''
}

export function isSupported(name: string): boolean {
  return (SUPPORTED_EXTENSIONS as readonly string[]).includes(fileExtension(name))
}

export function finalize(raw: string): ExtractResult {
  const text = raw.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  return text.length > MAX_TEXT_CHARS ? { text: text.slice(0, MAX_TEXT_CHARS), truncated: true, originalChars: text.length } : { text, truncated: false }
}

async function extractPdf(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  const doc = await task.promise
  const pages: string[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent()
    let line = '', out = ''
    for (const item of content.items) {
      if (!('str' in item)) continue
      line += item.str
      if (item.hasEOL) { out += line + '\n'; line = '' } else if (item.str && !item.str.endsWith(' ')) line += ' '
    }
    out += line
    if (out.trim()) pages.push(`[Page ${n}]\n${out.trim()}`)
  }
  await task.destroy()
  return pages.join('\n\n')
}

async function extractDocx(file: File): Promise<string> {
  const mammoth = await import('mammoth')
  const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })
  return value
}

const slideNumber = (path: string) => Number(/slide(\d+)\.xml$/.exec(path)?.[1] ?? 0)

/** Pulls <a:t> text runs out of each slide (and speaker notes) of a .pptx archive. */
export async function pptxToText(data: ArrayBuffer | Uint8Array): Promise<string> {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(data)
  const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml')
  const paragraphs = (xml: string) =>
    Array.from(parse(xml).getElementsByTagNameNS('*', 'p'))
      .map(p => Array.from(p.getElementsByTagNameNS('*', 't')).map(t => t.textContent ?? '').join(''))
      .filter(Boolean)
  const slides = Object.keys(zip.files).filter(p => /^ppt\/slides\/slide\d+\.xml$/.test(p)).sort((a, b) => slideNumber(a) - slideNumber(b))
  const out: string[] = []
  for (const path of slides) {
    const n = slideNumber(path)
    const body = paragraphs(await zip.files[path].async('string'))
    const notesFile = zip.files[`ppt/notesSlides/notesSlide${n}.xml`]
    const notes = notesFile ? paragraphs(await notesFile.async('string')).filter(l => !/^\d+$/.test(l)) : []
    if (body.length || notes.length) out.push(`[Slide ${n}]\n${body.join('\n')}${notes.length ? `\nNotes: ${notes.join(' ')}` : ''}`)
  }
  return out.join('\n\n')
}

type Cell = string | number | boolean | Date | null | undefined
const cellText = (c: Cell) => c == null ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c)

/** One block per sheet; each row is rendered "Header: value | Header: value" so values keep their column meaning. */
export function sheetsToText(sheets: { sheet: string; data: Cell[][] }[]): string {
  return sheets.map(({ sheet, data }) => {
    const rows = data.filter(r => r.some(c => cellText(c) !== ''))
    if (!rows.length) return ''
    const [header, ...rest] = rows
    const labels = header.map(cellText)
    const lines = rest.map(r => r.map((c, i) => cellText(c) === '' ? '' : `${labels[i] || `Col ${i + 1}`}: ${cellText(c)}`).filter(Boolean).join(' | '))
    return `[Sheet: ${sheet}]\n${labels.filter(Boolean).join(' | ')}\n${lines.filter(Boolean).join('\n')}`
  }).filter(Boolean).join('\n\n')
}

/** Minimal RFC 4180 style delimited-text parser (quoted fields, escaped quotes, newlines inside quotes). */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], field = '', quoted = false
  const src = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"') { if (src[i + 1] === '"') { field += '"'; i++ } else quoted = false } else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === delimiter) { row.push(field); field = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = '' }
    else field += ch
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows
}

export function delimitedToText(text: string, delimiter: string, name = 'Data'): string {
  return sheetsToText([{ sheet: name, data: parseDelimited(text, delimiter) }])
}

/** WebVTT transcript: each cue becomes "[hh:mm:ss] Speaker: text" so timestamps act as citation locators. */
export function vttToText(text: string): string {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  const stamp = /^(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,]\d+)?\s+-->\s+/
  for (let i = 0; i < lines.length; i++) {
    const m = stamp.exec(lines[i])
    if (!m) continue
    const time = `${String(Number(m[1] ?? 0)).padStart(2, '0')}:${m[2].padStart(2, '0')}:${m[3]}`
    const body: string[] = []
    for (i++; i < lines.length && lines[i].trim() !== ''; i++) body.push(lines[i].trim())
    i--
    const textLine = body.join(' ').replace(/<v\s+([^>]+)>/g, '$1: ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    if (textLine) out.push(`[${time}] ${textLine}`)
  }
  return out.join('\n')
}

const MAX_JSON_LINES = 5000

const slackTime = (ts: unknown): string => {
  const n = Number(ts)
  if (!Number.isFinite(n) || n <= 0) return ''
  const d = new Date(n * 1000).toISOString()
  return `${d.slice(0, 10)} ${d.slice(11, 16)}`
}

function flattenJson(value: unknown, path: string, out: string[]) {
  if (out.length >= MAX_JSON_LINES) return
  if (Array.isArray(value)) value.forEach((v, i) => flattenJson(v, `${path}[${i}]`, out))
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) flattenJson(v, path ? `${path}.${k}` : k, out)
  else if (value !== null && value !== undefined && String(value) !== '') out.push(`${path || 'value'}: ${String(value)}`)
}

/** Slack export (array of messages) becomes "[date time] user: text"; other JSON is flattened to "path: value" lines (capped). */
export function jsonToText(raw: string): string {
  const data: unknown = JSON.parse(raw)
  const isSlack = Array.isArray(data) && data.length > 0 && data.every(m => m && typeof m === 'object' && typeof (m as { text?: unknown }).text === 'string' && ('ts' in (m as object) || 'user' in (m as object) || 'user_name' in (m as object)))
  const out: string[] = []
  if (isSlack) {
    for (const m of data as { text: string; ts?: unknown; user?: string; user_name?: string; username?: string; user_profile?: { real_name?: string } }[]) {
      if (!m.text.trim()) continue
      const who = m.user_profile?.real_name ?? m.user_name ?? m.username ?? m.user ?? 'unknown'
      const t = slackTime(m.ts)
      out.push(`${t ? `[${t}] ` : ''}${who}: ${m.text.replace(/\s*\n\s*/g, ' ')}`)
      if (out.length >= MAX_JSON_LINES) break
    }
  } else flattenJson(data, '', out)
  return out.join('\n')
}

async function extractXlsx(file: File): Promise<string> {
  const { default: readXlsxFile } = await import('read-excel-file/browser')
  return sheetsToText((await readXlsxFile(file)) as { sheet: string; data: Cell[][] }[])
}

export async function extractText(file: File): Promise<ExtractResult> {
  const ext = fileExtension(file.name)
  let raw: string
  try {
    if (ext === 'pdf') raw = await extractPdf(file)
    else if (ext === 'docx') raw = await extractDocx(file)
    else if (ext === 'pptx') raw = await pptxToText(await file.arrayBuffer())
    else if (ext === 'xlsx') raw = await extractXlsx(file)
    else if (ext === 'csv') raw = delimitedToText(await file.text(), ',', file.name)
    else if (ext === 'tsv') raw = delimitedToText(await file.text(), '\t', file.name)
    else if (ext === 'vtt') raw = vttToText(await file.text())
    else if (ext === 'json') raw = jsonToText(await file.text())
    else if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) throw new NeedsVisionError('Images need AI reading to extract text.')
    else if (['md', 'markdown', 'txt'].includes(ext)) raw = await file.text()
    else throw new ExtractError('Unsupported file type. Use PDF, DOCX, PPTX, XLSX, CSV/TSV, JSON, VTT, images, Markdown, or text files.')
  } catch (e) {
    if (e instanceof ExtractError) throw e
    throw new ExtractError(`Could not read this ${ext.toUpperCase()} file. It may be damaged or password-protected.`)
  }
  const result = finalize(raw)
  if (!result.text) throw ext === 'pdf' ? new NeedsVisionError('No readable text found. This PDF may be scanned images.') : new ExtractError('No readable text found in this file.')
  return result
}
