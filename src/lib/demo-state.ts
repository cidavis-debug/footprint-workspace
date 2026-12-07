/**
 * Browser-side state for the throwaway demo (walkthrough position, question count, revised-spec upload).
 * It only drives the demo UI. It is not a security boundary: access control stays with Supabase RLS.
 */
import { useSyncExternalStore } from 'react'

export type DemoUpload = 'idle' | 'requested' | 'uploading' | 'analyzing' | 'done' | 'failed'
export type DemoState = {
  userId: string; workspaceId: string; step: number; tourOpen: boolean; questions: number; upload: DemoUpload
  /** The sample sub-workspace the walkthrough offers to open. */
  branchId?: string | undefined
  /** A workspace the walkthrough wants /app to switch to; cleared once applied. */
  goto?: string | undefined
}

export const DEMO_QUESTION_LIMIT = 15
export const DEMO_LIMIT_MESSAGE = `You have used all ${DEMO_QUESTION_LIMIT} questions in this demo. Create a free account to keep asking.`
const KEY = 'fp-demo'

const listeners = new Set<() => void>()
let cachedRaw: string | null = null
let cached: DemoState | null = null

export function readDemo(): DemoState | null {
  let raw: string | null = null
  try { raw = localStorage.getItem(KEY) } catch { return cached }
  if (raw !== cachedRaw) {
    cachedRaw = raw
    try { cached = raw ? JSON.parse(raw) as DemoState : null } catch { cached = null }
  }
  return cached
}

function write(next: DemoState | null) {
  cached = next
  cachedRaw = next ? JSON.stringify(next) : null
  try { if (cachedRaw) localStorage.setItem(KEY, cachedRaw); else localStorage.removeItem(KEY) } catch { /* private mode: keep in memory */ }
  listeners.forEach(l => l())
}

export const beginDemo = (userId: string, workspaceId: string, branchId?: string) => write({ userId, workspaceId, step: 0, tourOpen: true, questions: 0, upload: 'idle', branchId })
export const clearDemo = () => write(null)
export const updateDemo = (patch: Partial<DemoState>) => { const s = readDemo(); if (s) write({ ...s, ...patch }) }

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const useDemoState = () => useSyncExternalStore(subscribe, readDemo, () => null)

/** Counts one chat question. False once the demo's limit is used up. */
export function takeDemoQuestion(userId: string): boolean {
  const s = readDemo()
  const state = s && s.userId === userId ? s : { userId, workspaceId: '', step: 0, tourOpen: false, questions: 0, upload: 'idle' as const }
  if (state.questions >= DEMO_QUESTION_LIMIT) return false
  write({ ...state, questions: state.questions + 1 })
  return true
}
