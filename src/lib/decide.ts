/** "Which is right?": saves a person's decision about a conflict using existing columns (claim status, alert status and summary). */
import type { supabase as appClient } from '@/integrations/supabase/client'
import type { Decision } from './facts'

type Db = typeof appClient
export type Choice = 'a' | 'b' | 'both'
export type UndoToken = { claims: Record<string, string>; alerts: Record<string, { status: string; summary: string }> }

const day = () => new Date().toISOString().slice(0, 10)

/** One line that is appended to the alert so the reason is kept next to the conflict. */
export function decisionLine(d: Decision, choice: Choice, note: string, date = day()): string {
  const file = (s: { source?: { title: string } }) => s.source?.title ?? 'a file'
  const what = choice === 'both' ? 'Both values are fine.' : `Use ${(choice === 'a' ? d.a : d.b!).text} (${file(choice === 'a' ? d.a : d.b!)}).`
  return `Decision (${date}): ${what}${note.trim() ? ` Reason: ${note.trim()}` : ''}`
}

/** The chosen value becomes the approved one, the other stops counting, and the conflict closes. Returns what is needed to undo it. */
export async function applyDecision(db: Db, d: Decision, choice: Choice, note = ''): Promise<UndoToken> {
  const token: UndoToken = { claims: {}, alerts: {} }
  const winner = choice === 'a' ? d.a : choice === 'b' ? d.b : null, loser = choice === 'a' ? d.b : choice === 'b' ? d.a : null
  if (choice !== 'both' && !winner) throw new Error('There is nothing to choose between.')
  if (winner && winner.claim.status !== 'approved') { token.claims[winner.claim.id] = winner.claim.status; const { error } = await db.from('engineering_claims').update({ status: 'approved' }).eq('id', winner.claim.id); if (error) throw new Error(error.message) }
  if (loser) {
    token.claims[loser.claim.id] = loser.claim.status
    const { error } = await db.from('engineering_claims').update({ status: 'superseded' }).eq('id', loser.claim.id); if (error) throw new Error(error.message)
    // Other open conflicts that only existed because of the claim that lost no longer apply.
    for (const col of ['new_claim_id', 'related_claim_id'] as const) {
      const { data } = await db.from('engineering_alerts').select('id, status, summary').eq(col, loser.claim.id).in('status', ['open', 'reviewed']).neq('id', d.alert.id)
      for (const a of data ?? []) { token.alerts[a.id] = { status: a.status, summary: a.summary }; await db.from('engineering_alerts').update({ status: 'resolved' }).eq('id', a.id) }
    }
  }
  token.alerts[d.alert.id] = { status: d.alert.status, summary: d.alert.summary }
  const { error } = await db.from('engineering_alerts').update({ status: choice === 'both' ? 'dismissed' : 'resolved', summary: `${d.alert.summary}\n\n${decisionLine(d, choice, note)}` }).eq('id', d.alert.id)
  if (error) throw new Error(error.message)
  return token
}

export async function undoDecision(db: Db, token: UndoToken): Promise<void> {
  const byStatus = new Map<string, string[]>()
  for (const [id, status] of Object.entries(token.claims)) byStatus.set(status, [...(byStatus.get(status) ?? []), id])
  for (const [status, ids] of byStatus) await db.from('engineering_claims').update({ status }).in('id', ids)
  for (const [id, prev] of Object.entries(token.alerts)) await db.from('engineering_alerts').update({ status: prev.status, summary: prev.summary }).eq('id', id)
}
