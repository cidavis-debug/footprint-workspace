// Local-only security test for workspace sharing. Runs every migration in a throwaway in-memory Postgres (PGlite)
// with stand-ins for Supabase's auth and storage schemas. It never touches a real Supabase project.
// Usage: npm i --no-save @electric-sql/pglite && node supabase/tests/sharing-rls.mjs
//        (or set PGLITE_PATH to an existing @electric-sql/pglite/dist/index.js)
import fs from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
const { PGlite } = await import(process.env.PGLITE_PATH ? pathToFileURL(process.env.PGLITE_PATH).href : '@electric-sql/pglite')

const dir = fileURLToPath(new URL('../migrations/', import.meta.url))
const read = f => fs.readFileSync(dir + f, 'utf8')
const SHARING = '20261208000000_workspace_sharing.sql'
const DOWN = fs.readFileSync(fileURLToPath(new URL('../rollback/20261208000000_workspace_sharing.down.sql', import.meta.url)), 'utf8')
const db = new PGlite()
await db.exec(`
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE TABLE auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql AS $$ SELECT string_to_array(name,'/') $$;
GRANT USAGE ON SCHEMA public, auth, storage TO authenticated, anon, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated, anon;
`)
for (const f of fs.readdirSync(dir).sort().filter(f => f.endsWith('.sql') && f < SHARING)) await db.exec(read(f))

const [OWNER, EDITOR, VIEWER, STRANGER, GUEST] = [1, 2, 3, 4, 5].map(n => `00000000-0000-0000-0000-00000000000${n}`)
const emails = { [OWNER]: 'olive@x.test', [EDITOR]: 'eddie@x.test', [VIEWER]: 'vera@x.test', [STRANGER]: 'sam@x.test' }
for (const [id, email] of Object.entries(emails)) await db.exec(`INSERT INTO auth.users (id,email) VALUES ('${id}','${email}')`)
await db.exec(`INSERT INTO auth.users (id,email) VALUES ('${GUEST}', NULL)`)

let pass = 0, fail = 0
const as = async (user, sql, claims = {}) => {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub','${user}',false), set_config('request.jwt.claims','${JSON.stringify(claims)}',false); SET ROLE authenticated;`)
  return db.query(sql)
}
const root = async sql => { await db.exec('RESET ROLE'); return db.query(sql) }
const one = async (user, sql) => (await as(user, sql)).rows[0]
const count = async (user, from) => (await one(user, `SELECT count(*)::int n FROM ${from}`)).n
const check = (name, ok, detail = '') => { if (ok) pass++; else { fail++; console.log('FAIL', name, detail) } }
const is = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
/** A write is refused if it errors, or if it silently touches no rows. */
const refused = async (name, user, sql, re, claims) => {
  try { const r = await as(user, sql, claims); check(name, !re && (r.affectedRows ?? 0) === 0 && r.rows.length === 0, `allowed: ${r.affectedRows} affected, ${r.rows.length} rows`) }
  catch (e) { check(name, !re || re.test(e.message), e.message) }
}

// ---- data that exists BEFORE the migration
const wsOf = async (owner) => (await root(`SELECT id FROM public.workspaces WHERE owner_id='${owner}' AND name='Personal'`)).rows[0].id
const personal = await wsOf(OWNER)
const mk = async (owner, name, parent) => (await root(`INSERT INTO public.workspaces (owner_id,name,parent_id) VALUES ('${owner}','${name}',${parent ? `'${parent}'` : 'NULL'}) RETURNING id`)).rows[0].id
const ROVER = await mk(OWNER, 'Rover')
const POWER = await mk(OWNER, 'Power', ROVER)
const BATTERY = await mk(OWNER, 'Battery', POWER)
const THERMAL = await mk(OWNER, 'Thermal', ROVER)
const HIJACK = await mk(STRANGER, 'Hijack', ROVER) // allowed by the old rules
const seed = async (ws, label) => {
  const col = (await root(`SELECT id FROM public.collections WHERE workspace_id='${ws}' LIMIT 1`)).rows[0].id
  const src = (await root(`INSERT INTO public.sources (workspace_id,collection_id,title,file_path) VALUES ('${ws}','${col}','${label}','${ws}/${label}.pdf') RETURNING id`)).rows[0].id
  const claim = (await root(`INSERT INTO public.engineering_claims (workspace_id,source_id,type,subject,attribute,value) VALUES ('${ws}','${src}','requirement','s','a','1') RETURNING id`)).rows[0].id
  const alert = (await root(`INSERT INTO public.engineering_alerts (workspace_id,new_claim_id,alert_type,title,summary) VALUES ('${ws}','${claim}','possible_conflict','t','s') RETURNING id`)).rows[0].id
  await root(`INSERT INTO public.source_changes (workspace_id,source_id,source_title,version_from,version_to) VALUES ('${ws}','${src}','${label}',1,2)`)
  await root(`INSERT INTO storage.objects (bucket_id,name) VALUES ('sources','${ws}/${label}.pdf')`)
  return { col, src, claim, alert }
}
const r = await seed(ROVER, 'rover'), p = await seed(POWER, 'power'), b = await seed(BATTERY, 'battery'), t = await seed(THERMAL, 'thermal'), mine = await seed(personal, 'private')
const oldChat = (await root(`INSERT INTO public.conversations (workspace_id,title) VALUES ('${ROVER}','old chat') RETURNING id`)).rows[0].id
await root(`INSERT INTO public.messages (conversation_id,role,content) VALUES ('${oldChat}','user','secret question')`)

await db.exec('RESET ROLE'); await db.exec(read(SHARING))

// ---- existing data still works
is('owner still sees all their workspaces', await count(OWNER, 'public.workspaces'), 5)
is('owner still sees all their sources', await count(OWNER, 'public.sources'), 5)
is('owner keeps old chat', await count(OWNER, 'public.messages'), 1)
is('foreign child was detached', (await root(`SELECT parent_id FROM public.workspaces WHERE id='${HIJACK}'`)).rows[0].parent_id, null)

// ---- non-members see nothing
for (const table of ['public.sources', 'public.engineering_claims', 'public.engineering_alerts', 'public.source_changes', 'public.conversations', 'public.messages', 'storage.objects'])
  is(`stranger sees nothing in ${table}`, await count(STRANGER, table), 0)
is('stranger sees only their own workspaces', await count(STRANGER, 'public.workspaces'), 2)
await refused('stranger cannot add a source', STRANGER, `INSERT INTO public.sources (workspace_id,title) VALUES ('${ROVER}','x')`, /row-level/)
await refused('stranger cannot nest under it', STRANGER, `INSERT INTO public.workspaces (owner_id,name,parent_id) VALUES ('${STRANGER}','x','${ROVER}')`, /row-level/)
await refused('stranger cannot upload a file', STRANGER, `INSERT INTO storage.objects (bucket_id,name) VALUES ('sources','${ROVER}/evil.pdf')`, /row-level/)
await refused('stranger cannot list people', STRANGER, `SELECT * FROM public.list_workspace_people('${ROVER}')`, /do not have access/)
await refused('stranger cannot invite', STRANGER, `SELECT public.invite_to_workspace('${ROVER}','a@b.co','editor')`, /Only the owner/)
await refused('membership table is closed', STRANGER, `INSERT INTO public.workspace_members VALUES ('${ROVER}','${STRANGER}','editor')`, /permission denied/)
await refused('invitation table is closed', STRANGER, `SELECT * FROM public.workspace_invitations`, /permission denied/)

// ---- invitations
const invite = async (ws, email, role) => (await one(OWNER, `SELECT public.invite_to_workspace('${ws}','${email}','${role}') t`)).t
const editorTok = await invite(ROVER, 'Eddie@X.test', 'editor')
const viewerTok = await invite(POWER, 'vera@x.test', 'viewer')
check('token is long and random', /^[0-9a-f]{64}$/.test(editorTok) && editorTok !== viewerTok)
is('raw token is not stored', (await root(`SELECT count(*)::int n FROM public.workspace_invitations WHERE token_hash='${editorTok}'`)).rows[0].n, 0)
await refused('wrong email cannot accept', STRANGER, `SELECT public.accept_invitation('${editorTok}')`, /different email/)
is('wrong email learns no name', (await one(STRANGER, `SELECT workspace_name FROM public.preview_invitation('${editorTok}')`)).workspace_name, null)
await refused('guessed token fails', EDITOR, `SELECT public.accept_invitation('${'a'.repeat(64)}')`, /not valid/)
await refused('guest cannot accept', GUEST, `SELECT public.accept_invitation('${editorTok}')`, /own account/, { is_anonymous: true })
await refused('guest cannot invite even on their own workspace', GUEST, `SELECT public.invite_to_workspace((SELECT id FROM public.workspaces WHERE owner_id='${GUEST}' LIMIT 1),'a@b.co','editor')`, /Only the owner/, { is_anonymous: true })
is('invitee sees the name before accepting', (await one(EDITOR, `SELECT workspace_name, role, reason FROM public.preview_invitation('${editorTok}')`)), { workspace_name: 'Rover', role: 'editor', reason: null })
await as(EDITOR, `SELECT public.accept_invitation('${editorTok}')`)
await as(VIEWER, `SELECT public.accept_invitation('${viewerTok}')`)
await refused('token cannot be reused', EDITOR, `SELECT public.accept_invitation('${editorTok}')`, /already used/)
await refused('cannot invite someone already in', OWNER, `SELECT public.invite_to_workspace('${BATTERY}','eddie@x.test','viewer')`, /already has access/)
await refused('cannot invite as owner', OWNER, `SELECT public.invite_to_workspace('${ROVER}','z@x.test','owner')`, /editor or viewer/)
const cancelled = await invite(THERMAL, 'sam@x.test', 'viewer')
const cancelId = (await one(OWNER, `SELECT id FROM public.list_workspace_invitations('${THERMAL}')`)).id
await as(OWNER, `SELECT public.cancel_invitation('${cancelId}')`)
await refused('cancelled invite fails', STRANGER, `SELECT public.accept_invitation('${cancelled}')`, /cancelled/)
const expired = await invite(THERMAL, 'sam@x.test', 'viewer')
await root(`UPDATE public.workspace_invitations SET expires_at = now() - interval '1 minute' WHERE accepted_at IS NULL AND revoked_at IS NULL`)
await refused('expired invite fails', STRANGER, `SELECT public.accept_invitation('${expired}')`, /expired/)

// ---- inheritance goes down, never up or sideways
is('editor of Rover sees the whole tree', await count(EDITOR, 'public.sources'), 4)
is('editor never sees the private workspace', await count(EDITOR, `public.sources WHERE workspace_id='${personal}'`), 0)
is('viewer of Power sees Power and Battery only', (await as(VIEWER, `SELECT title FROM public.sources ORDER BY title`)).rows.map(x => x.title), ['battery', 'power'])
for (const table of ['public.engineering_claims', 'public.engineering_alerts', 'public.source_changes', 'storage.objects'])
  is(`viewer sees exactly their two in ${table}`, await count(VIEWER, table), 2)
is('viewer cannot see the parent workspace', await count(VIEWER, `public.workspaces WHERE id='${ROVER}'`), 0)
is('access summary', (await as(VIEWER, `SELECT role, shared_with_me FROM public.my_workspace_access() WHERE workspace_id='${BATTERY}'`)).rows[0], { role: 'viewer', shared_with_me: true })
is('owner access summary', (await one(OWNER, `SELECT role, shared_with_me FROM public.my_workspace_access() WHERE workspace_id='${BATTERY}'`)), { role: 'owner', shared_with_me: false })
is('chats are private: editor sees none of the owner\'s', await count(EDITOR, 'public.messages'), 0)

// ---- viewers cannot write anything shared
await refused('viewer: add source', VIEWER, `INSERT INTO public.sources (workspace_id,title) VALUES ('${POWER}','x')`, /row-level/)
await refused('viewer: edit source', VIEWER, `UPDATE public.sources SET title='x' WHERE id='${p.src}'`)
await refused('viewer: delete source', VIEWER, `DELETE FROM public.sources WHERE id='${p.src}'`)
await refused('viewer: edit claim', VIEWER, `UPDATE public.engineering_claims SET value='9' WHERE id='${p.claim}'`)
await refused('viewer: delete claim', VIEWER, `DELETE FROM public.engineering_claims WHERE id='${p.claim}'`)
await refused('viewer: resolve alert', VIEWER, `UPDATE public.engineering_alerts SET status='resolved' WHERE id='${p.alert}'`)
await refused('viewer: delete history', VIEWER, `DELETE FROM public.source_changes WHERE workspace_id='${POWER}'`)
await refused('viewer: add collection', VIEWER, `INSERT INTO public.collections (workspace_id,name) VALUES ('${POWER}','x')`, /row-level/)
await refused('viewer: upload', VIEWER, `INSERT INTO storage.objects (bucket_id,name) VALUES ('sources','${POWER}/x.pdf')`, /row-level/)
await refused('viewer: delete file', VIEWER, `DELETE FROM storage.objects WHERE name='${POWER}/power.pdf'`)
await refused('viewer: sub-workspace', VIEWER, `INSERT INTO public.workspaces (owner_id,name,parent_id) VALUES ('${VIEWER}','x','${POWER}')`, /row-level/)
await refused('viewer: rename', VIEWER, `UPDATE public.workspaces SET name='x' WHERE id='${POWER}'`)
const vChat = (await one(VIEWER, `INSERT INTO public.conversations (workspace_id,title) VALUES ('${POWER}','vera') RETURNING id`)).id
await as(VIEWER, `INSERT INTO public.messages (conversation_id,role,content) VALUES ('${vChat}','user','hi')`)
is('viewer can ask and keeps their own chat', await count(VIEWER, 'public.messages'), 1)
is('owner cannot read a viewer\'s chat', await count(OWNER, `public.messages WHERE conversation_id='${vChat}'`), 0)
await refused('cannot write into someone else\'s chat', EDITOR, `INSERT INTO public.messages (conversation_id,role,content) VALUES ('${vChat}','user','x')`, /row-level/)
await refused('cannot start a chat in another name', VIEWER, `INSERT INTO public.conversations (workspace_id,title,created_by) VALUES ('${POWER}','x','${OWNER}')`, /row-level/)

// ---- editors write content but do not manage
await as(EDITOR, `INSERT INTO public.sources (workspace_id,title,file_path) VALUES ('${POWER}','by editor','${POWER}/e.pdf')`)
await as(EDITOR, `INSERT INTO storage.objects (bucket_id,name) VALUES ('sources','${POWER}/e.pdf')`)
is('editor wrote a source', await count(OWNER, `public.sources WHERE title='by editor'`), 1)
const child = (await one(EDITOR, `INSERT INTO public.workspaces (owner_id,name,parent_id) VALUES ('${EDITOR}','Motors','${POWER}') RETURNING id`)).id
check('editor can create a sub-workspace and read it back', !!child)
is('owner owns what the editor created', (await one(OWNER, `SELECT public.workspace_role('${child}') r`)).r, 'owner')
await refused('editor cannot invite', EDITOR, `SELECT public.invite_to_workspace('${ROVER}','a@b.co','viewer')`, /Only the owner/)
await refused('editor cannot invite on the child they made', EDITOR, `SELECT public.invite_to_workspace('${child}','a@b.co','viewer')`, /Only the owner/)
await refused('editor cannot change roles', EDITOR, `SELECT public.set_member_role('${ROVER}','${EDITOR}','editor')`, /Only the owner/)
await refused('editor cannot remove others', EDITOR, `SELECT public.remove_member('${POWER}','${VIEWER}')`, /Not allowed/)
await refused('editor cannot delete the workspace', EDITOR, `DELETE FROM public.workspaces WHERE id='${ROVER}'`)
await refused('editor cannot rename', EDITOR, `UPDATE public.workspaces SET name='x' WHERE id='${ROVER}'`)
await refused('owner cannot be removed', OWNER, `SELECT public.remove_member('${ROVER}','${OWNER}')`, /not added/)

// ---- no leaking across workspaces
const own = await wsOf(EDITOR)
await refused('editor cannot move a source out', EDITOR, `UPDATE public.sources SET workspace_id='${own}' WHERE id='${r.src}'`, /cannot move/)
await refused('editor cannot move a claim out', EDITOR, `UPDATE public.engineering_claims SET workspace_id='${own}' WHERE id='${r.claim}'`, /cannot move/)
await refused('source cannot point at another workspace\'s file', EDITOR, `INSERT INTO public.sources (workspace_id,title,file_path) VALUES ('${own}','x','${personal}/private.pdf')`, /row-level/)
await refused('claim cannot cite a foreign source', EDITOR, `INSERT INTO public.engineering_claims (workspace_id,source_id,type,subject,attribute,value) VALUES ('${own}','${mine.src}','requirement','s','a','1')`, /row-level/)
await refused('alert cannot point at a foreign claim', EDITOR, `INSERT INTO public.engineering_alerts (workspace_id,new_claim_id,alert_type,title,summary) VALUES ('${own}','${mine.claim}','possible_conflict','t','s')`, /row-level/)
await refused('history cannot point at a foreign source', EDITOR, `INSERT INTO public.source_changes (workspace_id,source_id,source_title,version_from,version_to) VALUES ('${own}','${mine.src}','x',1,2)`, /row-level/)
await refused('source cannot use a foreign collection', EDITOR, `INSERT INTO public.sources (workspace_id,title,collection_id) VALUES ('${own}','x','${mine.col}')`, /row-level/)
await refused('file cannot be renamed into a private folder', EDITOR, `UPDATE storage.objects SET name='${personal}/x.pdf' WHERE name='${POWER}/e.pdf'`, /row-level/)
await refused('oddly named file belongs to nobody', EDITOR, `INSERT INTO storage.objects (bucket_id,name) VALUES ('sources','loose.pdf')`, /row-level/)
await refused('workspace cannot be re-parented', OWNER, `UPDATE public.workspaces SET parent_id='${personal}' WHERE id='${THERMAL}'`, /cannot change owner or move/)
await refused('workspace owner cannot be changed', OWNER, `UPDATE public.workspaces SET owner_id='${EDITOR}' WHERE id='${ROVER}'`, /cannot change owner or move/)

// ---- changes take effect immediately
await as(OWNER, `SELECT public.set_member_role('${ROVER}','${EDITOR}','viewer')`)
await refused('demoted editor can no longer write', EDITOR, `UPDATE public.sources SET title='x' WHERE id='${r.src}'`)
await as(OWNER, `SELECT public.remove_member('${ROVER}','${EDITOR}')`)
is('removed member sees no sources', await count(EDITOR, 'public.sources'), 0)
is('removed member loses files', await count(EDITOR, 'storage.objects'), 0)
is('removed member loses the sub-workspace they created', await count(EDITOR, `public.workspaces WHERE id='${child}'`), 0)
await as(VIEWER, `SELECT public.remove_member('${POWER}','${VIEWER}')`)
is('a member can leave', await count(VIEWER, 'public.sources'), 0)
is('leaving hides their old chat', await count(VIEWER, 'public.messages'), 0)
await refused('removed twice is an error', OWNER, `SELECT public.remove_member('${POWER}','${VIEWER}')`, /not added/)

// ---- signed out
await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false); SET ROLE anon`)
for (const sql of [`SELECT public.invite_to_workspace('${ROVER}','a@b.co','viewer')`, `SELECT * FROM public.my_workspace_access()`, `SELECT public.accept_invitation('x')`, 'SELECT * FROM public.workspaces', 'SELECT * FROM public.sources']) {
  try { await db.query(sql); check('signed-out is refused: ' + sql, false) } catch (e) { check('signed-out is refused', /permission denied/.test(e.message), e.message) }
}
is('signed-out sees no files', (await db.query('SELECT count(*)::int n FROM storage.objects')).rows[0].n, 0)

// ---- the owner can delete, and rollback restores the old rules
await as(OWNER, `DELETE FROM public.workspaces WHERE id='${THERMAL}'`)
is('owner deleted a sub-workspace', await count(OWNER, `public.workspaces WHERE id='${THERMAL}'`), 0)
const keepTok = await invite(ROVER, 'eddie@x.test', 'editor'); await as(EDITOR, `SELECT public.accept_invitation('${keepTok}')`)
await db.exec('RESET ROLE'); await db.exec(DOWN)
is('rollback: member loses access', await count(EDITOR, `public.sources WHERE workspace_id='${ROVER}'`), 0)
is('rollback: owner sees tree including editor-made child', await count(OWNER, `public.workspaces WHERE id='${child}'`), 1)
is('rollback: owner keeps chat', await count(OWNER, 'public.messages'), 2 - 1)
await db.exec('RESET ROLE'); await db.exec(read(SHARING))
is('migration can be applied again after rollback', await count(OWNER, `public.workspaces WHERE id='${ROVER}'`), 1)

console.log(`pass ${pass} fail ${fail}`)
process.exit(fail ? 1 : 0)
