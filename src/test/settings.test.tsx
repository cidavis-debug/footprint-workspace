import { describe, expect, it, beforeEach } from 'vitest'
import { DEFAULT_SETTINGS, initialsOf, readSettings, resetSettings, shouldSend, shownName, writeSettings } from '@/lib/settings'

const key = (e: Partial<{ key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }>) => ({ key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: false, ...e })

describe('settings', () => {
  beforeEach(() => localStorage.clear())
  it('starts with defaults and keeps each person separate', () => {
    expect(readSettings('a')).toEqual(DEFAULT_SETTINGS)
    writeSettings('a', { ...DEFAULT_SETTINGS, displayName: 'Alex Rivera', sendWith: 'mod-enter' })
    expect(readSettings('a').displayName).toBe('Alex Rivera')
    expect(readSettings('b')).toEqual(DEFAULT_SETTINGS)
    resetSettings('a')
    expect(readSettings('a')).toEqual(DEFAULT_SETTINGS)
  })
  it('ignores damaged saved data', () => {
    localStorage.setItem('fp-settings:a', '{nope')
    expect(readSettings('a')).toEqual(DEFAULT_SETTINGS)
    localStorage.setItem('fp-settings:a', JSON.stringify({ displayName: 5, sendWith: 'x', hideSources: 'yes' }))
    expect(readSettings('a')).toEqual(DEFAULT_SETTINGS)
  })
  it('shows the chosen name, else the email', () => {
    expect(shownName(DEFAULT_SETTINGS, 'c@x.com')).toBe('c@x.com')
    expect(shownName({ ...DEFAULT_SETTINGS, displayName: ' Alex ' }, 'c@x.com')).toBe('Alex')
    expect(initialsOf({ ...DEFAULT_SETTINGS, displayName: 'Alex Rivera' }, 'c@x.com')).toBe('AR')
    expect(initialsOf(DEFAULT_SETTINGS, 'cameron@x.com')).toBe('CA')
  })
  it('sends with the chosen key', () => {
    expect(shouldSend('enter', key({}))).toBe(true)
    expect(shouldSend('enter', key({ shiftKey: true }))).toBe(false)
    expect(shouldSend('mod-enter', key({}))).toBe(false)
    expect(shouldSend('mod-enter', key({ ctrlKey: true }))).toBe(true)
    expect(shouldSend('mod-enter', key({ metaKey: true }))).toBe(true)
  })
})
