import { ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './share-dialog.css'
import { ancestorIds, buildTree, type TreeNode, type WsNode } from '@/lib/workspace-tree'

type Props = {
  workspaces: WsNode[]
  value: string
  onChange: (id: string) => void
  onCreate?: (name: string, parentId: string | null) => Promise<void>
  /** Deletes a workspace and everything inside it. Offered only on workspaces I own. */
  onDelete?: (id: string) => Promise<void>
  /** Renames a workspace I own. */
  onRename?: (id: string, name: string) => Promise<void>
  busy?: boolean
}

const STORE = 'fp-ws-expanded'
const readExpanded = (): Set<string> => {
  try { const raw = JSON.parse(localStorage.getItem(STORE) ?? '[]'); return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []) } catch { return new Set() }
}

/** Expandable tree of workspaces, any depth. Each branch opens and closes on its own; the active workspace's branch is always revealed. */
const countBelow = (n: TreeNode): number => n.children.reduce((t, c) => t + 1 + countBelow(c), 0)

export function WorkspaceTree({ workspaces, value, onChange, onCreate, onDelete, onRename, busy }: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(readExpanded)
  const [adding, setAdding] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [confirming, setConfirming] = useState<TreeNode | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [deleting, setDeleting] = useState(false)
  const rootRef = useRef<HTMLUListElement>(null)
  const tree = useMemo(() => buildTree(workspaces), [workspaces])
  const own = tree.filter(n => !n.shared), shared = tree.filter(n => n.shared)

  const remember = (next: Set<string>) => { try { localStorage.setItem(STORE, JSON.stringify([...next])) } catch { /* ignore */ } return next }
  const open = (ids: string[]) => setExpanded(cur => ids.every(i => cur.has(i)) ? cur : remember(new Set([...cur, ...ids])))
  const toggle = (id: string) => setExpanded(cur => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return remember(next) })

  // Keep the active workspace visible: open every ancestor when it changes (switching, creating, deep links).
  useEffect(() => { if (value) open(ancestorIds(workspaces, value)) }, [value, workspaces]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!adding) return
    const onDoc = (e: MouseEvent) => { if (rootRef.current && !rootRef.current.contains(e.target as Node)) setAdding(null) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setAdding(null) }
    document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [adding])

  const submit = async (parentId: string) => {
    const trimmed = name.trim()
    if (!trimmed || !onCreate) return
    await onCreate(trimmed, parentId)
    open([parentId]); setName(''); setAdding(null)
  }

  const renderNode = (n: TreeNode): ReactNode => {
    const hasKids = n.children.length > 0
    const isOpen = expanded.has(n.id)
    const canDelete = !!onDelete && !n.shared && n.role !== 'viewer' && n.role !== 'editor' && (n.parent_id !== null || own.length > 1)
    const canAdd = !!onCreate && n.role !== 'viewer'
    const canRename = !!onRename && !n.shared && n.role !== 'viewer' && n.role !== 'editor'
    const childLevel = 'sub-workspace'
    return <li key={n.id} role="treeitem" aria-level={n.depth} aria-selected={value === n.id} aria-expanded={hasKids ? isOpen : undefined} className="ax-ws-node">
      <div className="ax-ws-row" data-depth={n.depth} style={{ ["--lvl" as string]: Math.min(n.depth - 1, 10) }}>
        {hasKids
          ? <button type="button" className="ax-ws-chev" data-open={isOpen} aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${n.name}`} aria-expanded={isOpen} onClick={() => toggle(n.id)}><ChevronRight size={14} aria-hidden="true" /></button>
          : <span className="ax-ws-chev ax-ws-chev-space" aria-hidden="true" />}
        {renaming === n.id
          ? <form className="ax-rename" onSubmit={e => { e.preventDefault(); void saveRename(n) }}>
              <input aria-label={`New name for ${n.name}`} value={newName} maxLength={80} onChange={e => setNewName(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setRenaming(null) }} onBlur={() => setRenaming(null)} autoFocus onFocus={e => e.currentTarget.select()} />
            </form>
          : <button type="button" className="ax-ws-item" data-active={value === n.id} aria-current={value === n.id ? 'true' : undefined} onClick={() => onChange(n.id)}>{n.name}</button>}
        {canRename && renaming !== n.id && <button type="button" className="ax-ws-add" aria-label={`Rename ${n.name}`} onClick={() => { setNewName(n.name); setRenaming(n.id) }}><Pencil size={13} aria-hidden="true" /></button>}
        {canDelete && <button type="button" className="ax-ws-add ax-ws-del" aria-label={`Delete ${n.name}`} onClick={() => setConfirming(n)}><Trash2 size={14} aria-hidden="true" /></button>}
        {canAdd && <button type="button" className="ax-ws-add" aria-label={`Add ${childLevel} to ${n.name}`} aria-expanded={adding === n.id} onClick={() => { setName(''); setAdding(a => a === n.id ? null : n.id); if (hasKids) open([n.id]) }}><Plus size={14} aria-hidden="true" /></button>}
      </div>
      {adding === n.id && <form className="ax-newform ax-newform-nested" onSubmit={e => { e.preventDefault(); void submit(n.id) }}>
        <input aria-label={`New ${childLevel} name`} placeholder={`New ${childLevel}…`} value={name} onChange={e => setName(e.target.value)} autoFocus />
        <button type="submit" disabled={busy || !name.trim()} aria-label={`Create ${childLevel}`}><Plus size={15} aria-hidden="true" /></button>
      </form>}
      {hasKids && <div className="ax-collapse" data-open={isOpen} inert={!isOpen || undefined}>
        <ul className="ax-subs" role="group">{n.children.map(renderNode)}</ul>
      </div>}
    </li>
  }

  const saveRename = async (n: TreeNode) => {
    const trimmed = newName.trim()
    setRenaming(null)
    if (!trimmed || trimmed === n.name || !onRename) return
    await onRename(n.id, trimmed)
  }

  const confirmDelete = async () => {
    if (!confirming || !onDelete) return
    setDeleting(true)
    try { await onDelete(confirming.id) } finally { setDeleting(false); setConfirming(null) }
  }
  const below = confirming ? countBelow(confirming) : 0

  return <>
    <ul ref={rootRef} className="ax-ws" role="tree" aria-label="Workspaces">
      {own.map(renderNode)}
      {shared.length > 0 && <li role="presentation" className="ax-ws-heading">Shared with you</li>}
      {shared.map(renderNode)}
    </ul>
    {confirming && createPortal(<div className="sh-scrim" onMouseDown={e => { if (e.target === e.currentTarget && !deleting) setConfirming(null) }} onKeyDown={e => { if (e.key === 'Escape' && !deleting) setConfirming(null) }}>
      <div className="sh-card" role="alertdialog" aria-modal="true" aria-labelledby="ws-del-title" aria-describedby="ws-del-body" style={{ width: 'min(420px, 100%)' }}>
        <h2 id="ws-del-title" style={{ margin: 0, fontSize: 18, overflowWrap: 'anywhere' }}>Delete “{confirming.name}”?</h2>
        <p id="ws-del-body" className="sh-note">This permanently deletes the workspace{below ? `, its ${below} sub-workspace${below === 1 ? '' : 's'},` : ''} and every source, claim, alert and chat in {below ? 'them' : 'it'}. It cannot be undone.</p>
        <div className="sh-invite" style={{ justifyContent: 'flex-end' }}>
          <button type="button" style={{ background: '#fff', color: '#12151b' }} disabled={deleting} onClick={() => setConfirming(null)} autoFocus>Cancel</button>
          <button type="button" style={{ background: '#b3261e', borderColor: '#b3261e' }} disabled={deleting} onClick={() => void confirmDelete()}>{deleting ? 'Deleting…' : 'Delete'}</button>
        </div>
      </div>
    </div>, document.body)}
  </>
}
