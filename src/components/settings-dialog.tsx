import { Download, LogOut, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { WorkspaceNode } from '@/components/workspace-picker'
import { supabase } from '@/integrations/supabase/client'
import { STATUS_LABEL, type Connection } from '@/lib/connections'
import { supabaseConnections } from '@/lib/connections-api'
import { exportFilename, initialsOf, resetSettings, shownName, useSettings } from '@/lib/settings'
import './settings.css'

type Digest = 'off' | 'daily' | 'weekly'
/** Opt-in for the summary email, kept in the person's account data so no table is needed. */
function EmailSummary() {
  const [value, setValue] = useState<Digest>('off'), [ready, setReady] = useState(false), [msg, setMsg] = useState('')
  useEffect(() => { void supabase.auth.getUser().then(({ data }) => { const d = (data.user?.user_metadata as { digest?: string } | undefined)?.digest; setValue(d === 'daily' || d === 'weekly' ? d : 'off'); setReady(true) }) }, [])
  const change = async (v: Digest) => {
    setValue(v); setMsg('')
    const { error } = await supabase.auth.updateUser({ data: { digest: v } })
    setMsg(error ? 'Could not save that. Please try again.' : v === 'off' ? 'No emails.' : 'Saved. Emails only go out when something changed.')
  }
  return <label className="st-field"><span>Email me what changed</span>
    <select value={value} disabled={!ready} onChange={e => void change(e.target.value as Digest)}>
      <option value="off">Don’t email me</option><option value="daily">Every day</option><option value="weekly">Every week</option>
    </select>{msg && <small role="status">{msg}</small>}</label>
}
export type SettingsTab = 'profile' | 'ask' | 'apps' | 'data'
const TABS: { id: SettingsTab; label: string }[] = [
  { id: 'profile', label: 'My profile' },
  { id: 'ask', label: 'Workspace and chat' },
  { id: 'apps', label: 'Connected apps' },
  { id: 'data', label: 'My data' },
]
const APP_NAME: Record<string, string> = { gmail: 'Gmail', google: 'Google Drive', microsoft: 'Microsoft Teams / SharePoint', slack: 'Slack', atlassian: 'Jira and Confluence' }
const SUPPORT = 'cameronid2005@gmail.com'

type Props = {
  userId: string
  email: string | null
  workspaces: WorkspaceNode[]
  /** Open workspace; connections are listed through it. */
  workspaceId: string
  initialTab?: SettingsTab
  onSignOut?: () => void
  onClose: () => void
}

/** Personal settings, opened from the profile card. Everything here is saved the moment it changes. */
export function SettingsDialog({ userId, email, workspaces, workspaceId, initialTab = 'profile', onSignOut, onClose }: Props) {
  const [tab, setTab] = useState<SettingsTab>(initialTab)
  const [s, update] = useSettings(userId)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  const nameLabel = shownName(s, email)

  return <div className="st-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="st-card" role="dialog" aria-modal="true" aria-labelledby="st-title">
      <header className="st-head">
        <h2 id="st-title">Settings</h2>
        <button type="button" className="st-x" aria-label="Close settings" onClick={onClose}><X size={16} aria-hidden="true" /></button>
      </header>
      <div className="st-body">
        <nav className="st-tabs" role="tablist" aria-label="Settings sections">
          {TABS.map(t => <button key={t.id} type="button" role="tab" id={`st-tab-${t.id}`} aria-selected={tab === t.id} aria-controls="st-panel" onClick={() => setTab(t.id)}>{t.label}</button>)}
        </nav>
        <section className="st-panel" id="st-panel" role="tabpanel" aria-labelledby={`st-tab-${tab}`}>
          {tab === 'profile' && <>
            <div className="st-me"><span className="st-avatar" aria-hidden="true">{initialsOf(s, email)}</span><div><b>{nameLabel}</b>{email && s.displayName.trim() && <small>{email}</small>}</div></div>
            <label className="st-field"><span>Name shown to you</span>
              <input value={s.displayName} maxLength={60} placeholder="For example, Alex Rivera" onChange={e => update({ displayName: e.target.value })} />
              <small>Shown in the top-right corner instead of your email.</small>
            </label>
            <div className="st-field"><span>Email you sign in with</span><p className="st-static">{email ?? 'Not available'}</p></div>
            {onSignOut && <button type="button" className="st-btn" onClick={onSignOut}><LogOut size={15} aria-hidden="true" /> Log out</button>}
          </>}
          {tab === 'ask' && <>
            <EmailSummary />
            <label className="st-field"><span>Open this workspace when I sign in</span>
              <select value={s.defaultWorkspace} onChange={e => update({ defaultWorkspace: e.target.value })}>
                <option value="">My first workspace</option>
                {workspaces.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </label>
            <label className="st-check"><input type="checkbox" checked={s.hideSources} onChange={e => update({ hideSources: e.target.checked })} />
              <span><b>Keep the Sources panel closed when I open Footprint</b><small>More room for the chat. You can still open it any time.</small></span></label>
            <fieldset className="st-field"><legend>Send my question with</legend>
              <label className="st-radio"><input type="radio" name="st-send" checked={s.sendWith === 'enter'} onChange={() => update({ sendWith: 'enter' })} /> Enter <small>(Shift + Enter adds a new line)</small></label>
              <label className="st-radio"><input type="radio" name="st-send" checked={s.sendWith === 'mod-enter'} onChange={() => update({ sendWith: 'mod-enter' })} /> Ctrl or Cmd + Enter <small>(Enter adds a new line)</small></label>
            </fieldset>
          </>}
          {tab === 'apps' && <ConnectedApps workspaceId={workspaceId} />}
          {tab === 'data' && <MyData userId={userId} />}
        </section>
      </div>
    </div>
  </div>
}

function ConnectedApps({ workspaceId }: { workspaceId: string }) {
  const [list, setList] = useState<Connection[] | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const api = supabaseConnections(workspaceId)
  const load = useCallback(async () => { try { setList((await api.list()).connections) } catch { setList([]); setError('We could not load your connected apps. Try again in a moment.') } }, [workspaceId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load() }, [load])
  const disconnect = async (id: string) => {
    setBusy(true); setError('')
    try { await api.disconnect(id); setConfirm(null); await load() } catch { setError('We could not disconnect that app. Try again.') } finally { setBusy(false) }
  }
  if (list === null) return <p className="st-note" role="status">Loading your connected apps…</p>
  return <>
    {list.length === 0 && !error && <p className="st-note">You have not connected any apps yet. Use “Add emails” or “Connect” on the Sources panel to bring in files and mail.</p>}
    {error && <p className="st-error" role="alert">{error}</p>}
    <ul className="st-list" aria-label="Connected apps">
      {list.map(c => <li key={c.id}>
        <span className="st-who"><b>{APP_NAME[c.provider] ?? c.provider}</b><small>{c.account} · {STATUS_LABEL[c.status]}{c.files ? ` · ${c.files} file${c.files === 1 ? '' : 's'}` : ''}</small></span>
        {confirm === c.id
          ? <span className="st-confirm"><small>Stop syncing and remove its files?</small><button type="button" className="st-btn st-danger" disabled={busy} onClick={() => void disconnect(c.id)}>{busy ? 'Disconnecting…' : 'Yes, disconnect'}</button><button type="button" className="st-btn" disabled={busy} onClick={() => setConfirm(null)}>Keep</button></span>
          : <button type="button" className="st-btn" aria-label={`Disconnect ${APP_NAME[c.provider] ?? c.provider} ${c.account}`} onClick={() => setConfirm(c.id)}>Disconnect</button>}
      </li>)}
    </ul>
  </>
}

function MyData({ userId }: { userId: string }) {
  const [state, setState] = useState<'idle' | 'working' | 'done' | 'failed'>('idle')
  const [cleared, setCleared] = useState(false)
  const download = async () => {
    setState('working')
    try {
      const [ws, src, convos, msgs] = await Promise.all([
        supabase.from('workspaces').select('id, name, parent_id, created_at'),
        supabase.from('sources').select('id, title, source_type, workspace_id, created_at'),
        supabase.from('conversations').select('id, workspace_id, title, created_at'),
        supabase.from('messages').select('conversation_id, role, content, created_at').order('created_at'),
      ])
      if (ws.error || src.error || convos.error || msgs.error) throw new Error('export')
      const body = { exported_at: new Date().toISOString(), workspaces: ws.data, sources: src.data, conversations: (convos.data ?? []).map(c => ({ ...c, messages: (msgs.data ?? []).filter(m => m.conversation_id === c.id).map(({ role, content, created_at }) => ({ role, content, created_at })) })) }
      const url = URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: 'application/json' }))
      const a = Object.assign(document.createElement('a'), { href: url, download: exportFilename() })
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url)
      setState('done')
    } catch { setState('failed') }
  }
  return <>
    <div className="st-field"><span>Download my data</span>
      <p className="st-static">Your workspaces, the names of your sources and your chat history, as one file.</p>
      <button type="button" className="st-btn" disabled={state === 'working'} onClick={() => void download()}><Download size={15} aria-hidden="true" /> {state === 'working' ? 'Preparing…' : 'Download my data'}</button>
      {state === 'done' && <small role="status">Your file was downloaded.</small>}
      {state === 'failed' && <small className="st-error" role="alert">We could not prepare your file. Try again.</small>}
    </div>
    <div className="st-field"><span>Reset my settings</span>
      <p className="st-static">Puts every setting on this page back to how it started. Your files and chats are not touched.</p>
      <button type="button" className="st-btn" onClick={() => { resetSettings(userId); setCleared(true) }}>Reset my settings</button>
      {cleared && <small role="status">Your settings were reset.</small>}
    </div>
    <div className="st-field"><span>Delete my account and data</span>
      <p className="st-static">We remove your account and everything in it within 30 days. Email us from the address you sign in with.</p>
      <a className="st-btn st-danger" href={`mailto:${SUPPORT}?subject=${encodeURIComponent('Delete my Footprint AI account')}`}>Email a deletion request</a>
    </div>
    <p className="st-note"><a href="/privacy">Privacy policy</a> · <a href="/terms">Terms</a></p>
  </>
}
