import { Copy, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { cancelInvitation, INVITE_DAYS, invitePerson, inviteUrl, listInvitations, listPeople, removeMember, ROLE_LABEL, setMemberRole, type Invitation, type MemberRole, type Person, type Role } from '@/lib/sharing'
import './share-dialog.css'

type Props = {
  workspaceId: string
  workspaceName: string
  userId: string
  /** My role on this workspace. */
  role: Role
  onClose: () => void
  /** Called after I leave a workspace. */
  onLeft: () => void
}

const message = (e: unknown) => e instanceof Error ? e.message : 'Something went wrong. Please try again.'

/** Who can open this workspace. The owner invites, changes roles and removes; everyone else can look and leave. */
export function ShareDialog({ workspaceId, workspaceName, userId, role, onClose, onLeft }: Props) {
  const isOwner = role === 'owner'
  const [people, setPeople] = useState<Person[] | null>(null)
  const [pending, setPending] = useState<Invitation[]>([])
  const [email, setEmail] = useState('')
  const [newRole, setNewRole] = useState<MemberRole>('viewer')
  const [link, setLink] = useState<{ email: string; url: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const [p, i] = await Promise.all([listPeople(workspaceId), isOwner ? listInvitations(workspaceId) : Promise.resolve([])])
      setPeople(p); setPending(i)
    } catch (e) { setPeople([]); setError(message(e)) }
  }, [workspaceId, isOwner])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  /** Runs one change, then reloads the lists. */
  const change = async (work: () => Promise<unknown>) => {
    setBusy(true); setError('')
    try { await work(); await load() } catch (e) { setError(message(e)) }
    setBusy(false)
  }
  const invite = () => {
    const to = email.trim()
    if (!to) return
    setLink(null); setCopied(false)
    void change(async () => {
      const token = await invitePerson(workspaceId, to, newRole)
      setLink({ email: to, url: inviteUrl(window.location.origin, token) }); setEmail('')
    })
  }
  const copy = async () => {
    if (!link) return
    try { await navigator.clipboard.writeText(link.url); setCopied(true) } catch { setError('Could not copy. Select the link and copy it by hand.') }
  }
  const remove = (p: Person) => {
    if (!window.confirm(`Remove ${p.email ?? 'this person'}? They lose access right away.`)) return
    void change(() => removeMember(p.granted_on, p.user_id))
  }
  const leave = async (p: Person) => {
    if (!window.confirm(`Leave “${p.granted_on_name}”? You will need a new invitation to come back.`)) return
    setBusy(true); setError('')
    try { await removeMember(p.granted_on, userId); onLeft() } catch (e) { setError(message(e)); setBusy(false) }
  }

  const count = people ? new Set(people.map(p => p.user_id)).size : 0

  return <div className="sh-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="sh-card" role="dialog" aria-modal="true" aria-labelledby="sh-title">
      <header className="sh-head">
        <h2 id="sh-title">Share “{workspaceName}”</h2>
        <button type="button" className="sh-x" aria-label="Close" onClick={onClose}><X size={16} aria-hidden="true" /></button>
      </header>

      {isOwner && <form className="sh-invite" onSubmit={e => { e.preventDefault(); invite() }}>
        <input type="email" required aria-label="Email to invite" placeholder="teammate@company.com" value={email} onChange={e => setEmail(e.target.value)} autoFocus />
        <select aria-label="Role for the invitation" value={newRole} onChange={e => setNewRole(e.target.value as MemberRole)}>
          <option value="viewer">Viewer</option>
          <option value="editor">Editor</option>
        </select>
        <button type="submit" disabled={busy || !email.trim()}>Invite</button>
      </form>}

      {link && <div className="sh-link" role="status">
        <p>Send this link to <b>{link.email}</b>. Footprint AI does not email it for you. It works once, for {INVITE_DAYS} days.</p>
        <div><input readOnly aria-label="Invitation link" value={link.url} onFocus={e => e.target.select()} /><button type="button" onClick={() => void copy()}><Copy size={13} aria-hidden="true" /> {copied ? 'Copied' : 'Copy link'}</button></div>
      </div>}

      {error && <p role="alert" className="sh-error">{error}</p>}

      <h3>{people ? `${count} ${count === 1 ? 'person has' : 'people have'} access` : 'Loading people…'}</h3>
      <ul className="sh-list">
        {people?.map(p => {
          const mine = p.user_id === userId, inherited = p.granted_on !== workspaceId
          return <li key={`${p.user_id}:${p.granted_on}`}>
            <span className="sh-who"><b>{p.full_name || p.email}{mine ? ' (you)' : ''}</b>
              <small>{p.full_name && p.email}{inherited && p.role !== 'owner' ? ` · added on “${p.granted_on_name}”` : ''}</small></span>
            {isOwner && p.role !== 'owner'
              ? <>
                  <select aria-label={`Role for ${p.email}`} value={p.role} disabled={busy} onChange={e => void change(() => setMemberRole(p.granted_on, p.user_id, e.target.value as MemberRole))}>
                    <option value="viewer">Viewer</option>
                    <option value="editor">Editor</option>
                  </select>
                  <button type="button" disabled={busy} aria-label={`Remove ${p.email}`} onClick={() => remove(p)}>Remove</button>
                </>
              : <span className="sh-role">{ROLE_LABEL[p.role]}</span>}
            {mine && p.role !== 'owner' && <button type="button" disabled={busy} onClick={() => void leave(p)}>Leave</button>}
          </li>
        })}
      </ul>

      {pending.length > 0 && <>
        <h3>Invitations not accepted yet</h3>
        <ul className="sh-list">
          {pending.map(i => <li key={i.id}>
            <span className="sh-who"><b>{i.email}</b><small>Expires {new Date(i.expires_at).toLocaleDateString()}</small></span>
            <span className="sh-role">{ROLE_LABEL[i.role]}</span>
            <button type="button" disabled={busy} aria-label={`Cancel invitation for ${i.email}`} onClick={() => void change(() => cancelInvitation(i.id))}>Cancel</button>
          </li>)}
        </ul>
      </>}

      <p className="sh-note">Editors can add and change files. Viewers can read and ask questions. Access includes everything nested inside this workspace. Chats stay private to each person.</p>
    </div>
  </div>
}
