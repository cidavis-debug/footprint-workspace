import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { delimitedToText, extractText, finalize, NeedsVisionError, isSupported, jsonToText, MAX_TEXT_CHARS, parseDelimited, pptxToText, sheetsToText, vttToText } from '@/lib/extract-text'
import { engineeringPrompt, type EngineeringSource } from '@/lib/engineering-data'

const slideXml = (...lines: string[]) =>
  `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree>${lines.map(l => `<p:sp><p:txBody><a:p><a:r><a:t>${l}</a:t></a:r></a:p></p:txBody></p:sp>`).join('')}</p:spTree></p:cSld></p:sld>`

describe('extract-text', () => {
  it('recognises supported file types', () => {
    for (const n of ['a.PDF', 'b.docx', 'c.pptx', 'd.xlsx', 'e.md', 'f.txt', 'g.csv', 'h.tsv', 'i.json', 'j.vtt']) expect(isSupported(n)).toBe(true)
    for (const n of ['a.doc', 'b.xls', 'c.ppt', 'd.step']) expect(isSupported(n)).toBe(false)
  })

  it('normalises whitespace and caps very long text', () => {
    expect(finalize('a\r\n\r\n\r\n\r\nb  \n').text).toBe('a\n\nb')
    const long = finalize('x'.repeat(MAX_TEXT_CHARS + 10))
    expect(long.truncated).toBe(true)
    expect(long.text).toHaveLength(MAX_TEXT_CHARS)
  })

  it('extracts slide text in order, with notes', async () => {
    const zip = new JSZip()
    zip.file('ppt/slides/slide2.xml', slideXml('Power budget', 'Main rail 24 V'))
    zip.file('ppt/slides/slide1.xml', slideXml('Motor controller review'))
    zip.file('ppt/notesSlides/notesSlide2.xml', slideXml('Confirm with supplier'))
    const text = await pptxToText(await zip.generateAsync({ type: 'uint8array' }))
    expect(text).toBe('[Slide 1]\nMotor controller review\n\n[Slide 2]\nPower budget\nMain rail 24 V\nNotes: Confirm with supplier')
  })

  it('renders spreadsheet rows with their column headers', () => {
    const text = sheetsToText([{ sheet: 'BOM', data: [['Part', 'Voltage (V)', 'Qty'], ['Motor', 12, 2], [null, null, null], ['Sensor', 5, null]] }])
    expect(text).toBe('[Sheet: BOM]\nPart | Voltage (V) | Qty\nPart: Motor | Voltage (V): 12 | Qty: 2\nPart: Sensor | Voltage (V): 5')
  })

  it('prompt uses full extracted text and truncates oversized sources', () => {
    const src = (id: string, text: string): EngineeringSource => ({ id, title: id, status: 'ready', source_type: 'file', url: null, file_path: null, content_snippet: 'preview', content_text: text, engineering_analysis_status: 'complete', engineering_summary: null })
    const prompt = engineeringPrompt([src('a', 'full text beyond preview'), src('b', 'y'.repeat(100_000))], [], [], 'q')
    expect(prompt).toContain('full text beyond preview')
    expect(prompt).not.toContain('"preview"')
    expect(prompt).toContain('[text truncated]')
  })

  it('parses CSV and TSV with quotes into header-labelled rows', () => {
    expect(parseDelimited('a,b\n"x, y","say ""hi"""\n', ',')).toEqual([['a', 'b'], ['x, y', 'say "hi"']])
    expect(delimitedToText('Part,Voltage\nMotor,24 V\n', ',', 'bom.csv')).toBe('[Sheet: bom.csv]\nPart | Voltage\nPart: Motor | Voltage: 24 V')
    expect(delimitedToText('Part\tQty\nBolt\t4', '\t')).toContain('Qty: 4')
  })

  it('turns VTT cues into timestamped lines', () => {
    const vtt = 'WEBVTT\n\n1\n00:00:05.000 --> 00:00:08.000\n<v Ana>Main bus is 24 V.</v>\n\n01:02:03.500 --> 01:02:05.000\nBob: We moved to 12 V\nlater\n'
    expect(vttToText(vtt)).toBe('[00:00:05] Ana: Main bus is 24 V.\n[01:02:03] Bob: We moved to 12 V later')
  })

  it('formats Slack exports and flattens other JSON', () => {
    const slack = JSON.stringify([{ user: 'U1', user_profile: { real_name: 'Ana' }, text: 'Bus is 24 V', ts: '1764597780.000100' }, { user: 'U2', text: 'ok', ts: '1764597840' }])
    expect(jsonToText(slack)).toBe('[2025-12-01 14:03] Ana: Bus is 24 V\n[2025-12-01 14:04] U2: ok')
    expect(jsonToText('{"a":{"b":[1,"x"]},"c":null}')).toBe('a.b[0]: 1\na.b[1]: x')
    expect(() => jsonToText('not json')).toThrow()
  })
  it('flags images for AI reading and recognises their extensions', async () => {
    for (const n of ['a.png', 'b.JPG', 'c.jpeg', 'd.webp']) expect(isSupported(n)).toBe(true)
    await expect(extractText(new File([new Uint8Array([1, 2, 3])], 'scan.png', { type: 'image/png' }))).rejects.toBeInstanceOf(NeedsVisionError)
  })
})
