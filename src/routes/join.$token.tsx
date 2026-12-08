import { createFileRoute, Link, Navigate, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { Button } from '@/design-system/footprint-0a8b1a'
import { SiteLayout } from '@/components/site-layout'
import { pageHead } from '@/components/page-head'
import { useAuth } from '@/hooks/use-auth'
import { acceptInvitation, isToken, previewInvitation, ROLE_LABEL, type Preview } from '@/lib/sharing'
import '@/components/share-dialog.css'

// The token is part of the path (not "?token=") so that it survives the existing sign-in redirect unchanged.
export const Route = createFileRoute('/join/$token')({
  ssr: false,
  head: () => pageHead('Join a workspace — Footprint AI', 'Accept an invitation to a shared Footprint AI workspace.'),
  component: Join,
})

function Join() {
  const { token } = Route.useParams()
  return <JoinPage token={token} />
}

export function JoinPage({ token }: { token: string }) {
  const { user, loading, signOut } = useAuth()
  const navigate = useNavigate()
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const valid = isToken(token)
  const guest = !!user?.is_anonymous

  useEffect(() => {
    if (!user || guest || !valid) return
    let cancelled = false
    setPreview(null); setError('')
    previewInvitation(token)
      .then(p => { if (!cancelled) { if (p) setPreview(p); else setError('This invitation link is not valid.') } })
      .catch(() => { if (!cancelled) setError('Could not check this invitation. Please try again.') })
    return () => { cancelled = true }
  }, [user?.id, guest, valid, token])

  if (loading) return <SiteLayout><main className="sh-join"><p role="status">Checking your invitation…</p></main></SiteLayout>
  if (!user && valid) return <Navigate to="/login" search={{ redirect: `/join/${token}` }} replace />

  const accept = async () => {
    setBusy(true); setError('')
    try {
      const workspace = await acceptInvitation(token)
      await navigate({ to: '/app', search: { workspace } })
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not accept the invitation.'); setBusy(false) }
  }

  return <SiteLayout><main className="sh-join">
    {!valid && <><h1>Invitation link not valid</h1><p>Open the full link you were sent.</p></>}
    {valid && guest && <><h1>Use your own account</h1><p>You are in the demo. Leave it, then sign in with the email the invitation was sent to.</p><Button onClick={() => void signOut()}>Leave the demo and sign in</Button></>}
    {valid && !guest && !preview && !error && <p role="status">Checking your invitation…</p>}
    {preview && !preview.reason && <>
      <h1>Join “{preview.workspace_name}”</h1>
      <p>You are invited as {preview.role ? ROLE_LABEL[preview.role].toLowerCase() : 'a member'}. Signed in as {user?.email}. Your own workspaces stay private.</p>
      <Button variant="primary" onClick={() => void accept()} disabled={busy}>{busy ? 'Joining…' : 'Join workspace'}</Button>
    </>}
    {preview?.reason && <><h1>Cannot use this invitation</h1><p role="alert">{preview.reason}</p><p>Signed in as {user?.email}.</p><Button variant="quiet" onClick={() => void signOut()}>Sign in with another account</Button></>}
    {error && <p role="alert">{error}</p>}
    <p><Link to="/app" className="site-link">Go to my workspaces</Link></p>
  </main></SiteLayout>
}
