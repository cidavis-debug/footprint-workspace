import { describe, expect, it } from 'vitest'
import { needsPolling, sourceIndicator } from '@/lib/source-status'

const src = (status: string, a: string) => ({ status, engineering_analysis_status: a })

describe('sourceIndicator', () => {
  it('spins while queued, processing or reading', () => {
    expect(sourceIndicator(src('ready', 'pending'), true)).toEqual({ state: 'analyzing', label: 'Analyzing…' })
    expect(sourceIndicator(src('ready', 'processing'), false).state).toBe('analyzing')
    expect(sourceIndicator(src('indexing', 'pending'), false).state).toBe('reading')
  })
  it('shows complete, failed and idle', () => {
    expect(sourceIndicator(src('ready', 'complete'), false)).toEqual({ state: 'complete', label: 'Analyzed' })
    expect(sourceIndicator(src('ready', 'failed'), false).state).toBe('failed')
    expect(sourceIndicator(src('error', 'pending'), false).state).toBe('failed')
    expect(sourceIndicator(src('ready', 'pending'), false).state).toBe('idle')
  })
})

describe('needsPolling', () => {
  it('polls only while something is in flight', () => {
    expect(needsPolling([src('ready', 'complete'), src('ready', 'pending')], 0)).toBe(false)
    expect(needsPolling([src('ready', 'processing')], 0)).toBe(true)
    expect(needsPolling([src('indexing', 'pending')], 0)).toBe(true)
    expect(needsPolling([], 2)).toBe(true)
  })
})
