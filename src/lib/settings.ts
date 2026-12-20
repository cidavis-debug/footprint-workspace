import { useCallback, useEffect, useState } from 'react'

/** Personal preferences, saved in this browser for each signed-in person. */
export type Settings = {
  /** Name shown in the top-right profile card. Empty means show the email. */
  displayName: string
  /** Workspace to open after signing in. Empty means the first one. */
  defaultWorkspace: string
  /** Open with the Sources panel hidden to leave more room for the chat. */
  hideSources: boolean
  /** Which key sends a question: Enter, or Ctrl/Cmd + Enter (Enter then adds a new line). */
  sendWith: 'enter' | 'mod-enter'
}

export const DEFAULT_SETTINGS: Settings = { displayName: '', defaultWorkspace: '', hideSources: false, sendWith: 'enter' }

const key = (userId: string) => `fp-settings:${userId}`
const EVENT = 'fp-settings-changed'

export function readSettings(userId: string | null | undefined): Settings {
  if (!userId) return DEFAULT_SETTINGS
  try {
    const raw = JSON.parse(localStorage.getItem(key(userId)) ?? '{}') as Partial<Settings>
    return {
      displayName: typeof raw.displayName === 'string' ? raw.displayName.slice(0, 60) : '',
      defaultWorkspace: typeof raw.defaultWorkspace === 'string' ? raw.defaultWorkspace : '',
      hideSources: raw.hideSources === true,
      sendWith: raw.sendWith === 'mod-enter' ? 'mod-enter' : 'enter',
    }
  } catch { return DEFAULT_SETTINGS }
}

export function writeSettings(userId: string, next: Settings) {
  try { localStorage.setItem(key(userId), JSON.stringify(next)) } catch { /* storage full or blocked: keep working with defaults */ }
  window.dispatchEvent(new Event(EVENT))
}

export function resetSettings(userId: string) {
  try { localStorage.removeItem(key(userId)) } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVENT))
}

/** Settings for the signed-in person; every component using it updates when one changes. */
export function useSettings(userId: string | null | undefined): [Settings, (patch: Partial<Settings>) => void] {
  const [settings, setSettings] = useState(() => readSettings(userId))
  useEffect(() => {
    const sync = () => setSettings(readSettings(userId))
    sync()
    window.addEventListener(EVENT, sync); window.addEventListener('storage', sync)
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener('storage', sync) }
  }, [userId])
  const update = useCallback((patch: Partial<Settings>) => { if (userId) writeSettings(userId, { ...readSettings(userId), ...patch }) }, [userId])
  return [settings, update]
}

/** Name for the profile card: the chosen name, else the email. */
export const shownName = (s: Settings, email?: string | null) => s.displayName.trim() || email || ''

export const initialsOf = (s: Settings, email?: string | null) => {
  const name = s.displayName.trim()
  if (name) { const w = name.split(/\s+/); return ((w[0]?.[0] ?? '') + (w.length > 1 ? w[w.length - 1]![0]! : w[0]?.[1] ?? '')).toUpperCase() }
  return (email ?? '?').slice(0, 2).toUpperCase()
}

/** True when this key press should send the question. */
export const shouldSend = (sendWith: Settings['sendWith'], e: { key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) =>
  e.key === 'Enter' && (sendWith === 'enter' ? !e.shiftKey : e.ctrlKey || e.metaKey)

/** Chat history as a downloadable file (my own conversations; access rules still apply). */
export function exportFilename(now = new Date()) { return `footprint-ai-my-data-${now.toISOString().slice(0, 10)}.json` }
