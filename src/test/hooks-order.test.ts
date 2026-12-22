import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** Signing out sets `user` to null mid-render; a hook below an early return then runs fewer times and React crashes (error #300). */
describe('Workspace page hook order', () => {
  it('calls no hook after its early returns', () => {
    const src = readFileSync('src/routes/app.tsx', 'utf8')
    const start = src.indexOf('function Workspace()')
    const end = src.indexOf('<AppShell workspaces=', start)
    const body = src.slice(start, end)
    const early = body.indexOf('if (!user) return <Navigate')
    expect(early).toBeGreaterThan(0)
    expect(body.slice(early)).not.toMatch(/\buse(State|Effect|Memo|Ref|Callback|Query|Settings|Auth)\(/)
  })
})
