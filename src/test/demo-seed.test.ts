import { readdirSync } from 'node:fs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { demoFile, demoPath } from './demo-extract-mocks'
import { DEMO_ALERTS, DEMO_SOURCES, DEMO_SPEC_FILE, DEMO_VOLTAGE_ALERT_TITLE } from '@/lib/demo-seed'
import { extractText } from '@/lib/extract-text'
import { findQuote } from '@/lib/quote-locate'
import { MAX_ANALYSIS_CLAIMS } from '@/lib/truncation'

vi.mock('pdfjs-dist', () => import('pdfjs-dist/legacy/build/pdf.mjs'))
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', async () => ({ default: (await import('./demo-extract-mocks')).pdfWorkerUrl() }))
vi.mock('mammoth', async () => {
  const m = await vi.importActual<any>('mammoth')
  const lib = m.default ?? m
  return { extractRawText: ({ arrayBuffer }: { arrayBuffer: ArrayBuffer }) => lib.extractRawText({ buffer: Buffer.from(arrayBuffer) }) }
})
vi.mock('read-excel-file/browser', async () => {
  const m = await vi.importActual<any>('read-excel-file/node')
  return { default: async (f: Blob) => (m.default ?? m)(Buffer.from(await f.arrayBuffer())) }
})

const claims = DEMO_SOURCES.flatMap(s => s.claims.map(c => ({ ...c, file: s.file })))
const byKey = new Map(claims.map(c => [c.key, c]))

describe('demo seed snapshot', () => {
  const texts = new Map<string, string>()
  beforeAll(async () => {
    for (const s of DEMO_SOURCES) texts.set(s.file, (await extractText(demoFile(s.file))).text)
  }, 60_000)

  it('covers exactly the ten demo documents', () => {
    const onDisk = readdirSync(demoPath('')).filter(f => f !== 'v2' && !f.endsWith('.md')).sort()
    expect(DEMO_SOURCES.map(s => s.file).sort()).toEqual(onDisk)
    expect(onDisk).toHaveLength(10)
  })

  it('quotes every evidence excerpt verbatim from the extracted text', () => {
    const missing = claims.filter(c => !findQuote(texts.get(c.file) ?? '', c.evidence_excerpt)).map(c => `${c.file} [${c.key}] "${c.evidence_excerpt}"`)
    expect(missing).toEqual([])
  })

  it('has unique, well-formed claims within the app limits', () => {
    expect(byKey.size).toBe(claims.length)
    expect(claims.length).toBeGreaterThanOrEqual(50)
    for (const s of DEMO_SOURCES) {
      expect(s.claims.length).toBeGreaterThanOrEqual(5)
      expect(s.claims.length).toBeLessThanOrEqual(Math.min(8, MAX_ANALYSIS_CLAIMS))
      expect(s.summary.length).toBeLessThanOrEqual(2000)
    }
    for (const c of claims) {
      expect(c.subject && c.attribute && c.value && c.evidence_excerpt).toBeTruthy()
      expect(c.confidence).toBeGreaterThanOrEqual(0)
      expect(c.confidence).toBeLessThanOrEqual(1)
    }
  })

  it('has six alerts that all point at seeded claims', () => {
    expect(DEMO_ALERTS).toHaveLength(6)
    for (const a of DEMO_ALERTS) {
      const fresh = byKey.get(a.new_claim)
      expect(fresh, a.title).toBeDefined()
      if (a.alert_type === 'unsupported_assumption') {
        expect(a.related_claim).toBeNull()
        expect(fresh?.type).toBe('assumption')
      } else {
        const related = byKey.get(a.related_claim ?? '')
        expect(related, a.title).toBeDefined()
        expect(related?.file).not.toBe(fresh?.file)
        expect(related?.value).not.toBe(fresh?.value)
      }
    }
    expect(DEMO_ALERTS.some(a => a.title === DEMO_VOLTAGE_ALERT_TITLE)).toBe(true)
  })

  it('keeps the decoys quiet: agreeing mass and Wi-Fi claims, and a superseded 20 kg figure', () => {
    const alerted = DEMO_ALERTS.flatMap(a => [a.new_claim, a.related_claim])
    const mass = claims.filter(c => c.subject === 'Vehicle mass' && c.value === '18')
    const wifi = claims.filter(c => c.subject === 'Wi-Fi telemetry' && c.value === '5' && c.unit === 'GHz')
    expect(new Set(mass.map(c => c.file)).size).toBeGreaterThanOrEqual(4)
    expect(new Set(wifi.map(c => c.file)).size).toBeGreaterThanOrEqual(4)
    const old = claims.find(c => c.value === '20' && c.unit === 'kg')
    expect(old?.status).toBe('superseded')
    for (const c of [...mass, ...wifi, old!]) expect(alerted).not.toContain(c.key)
  })

  it('ships a revised specification that differs from the original', async () => {
    const revised = (await extractText(demoFile(`v2/${DEMO_SPEC_FILE}`))).text
    expect(revised).not.toBe(texts.get(DEMO_SPEC_FILE))
    expect(revised).toContain('12 V')
  }, 30_000)
})
