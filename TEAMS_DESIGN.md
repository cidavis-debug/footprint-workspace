# Shared team access: design and security rules

Status: built on branch `teams`. **Not live** until the SQL in `APPLY_TEAMS_MIGRATION.md` is applied and the branch is published.

## The model

| Rule | Detail |
|---|---|
| Owner | The creator of the **top** workspace. Exactly one. Cannot be removed. |
| Roles you can invite | Editor (read and write) or Viewer (read and ask). |
| Reach | Access to a workspace covers everything nested under it. Never parents or siblings. |
| Only the owner | Invite, cancel, change roles, remove people, rename or delete workspaces. |
| Anyone invited | Can leave. |
| Chats | Private to the person who wrote them, including from the owner. |
| Invitations | One-time link, 7 days, bound to one email address. Only a hash of the token is stored. The app does not send email; the owner copies the link. |
| Demo visitors | Cannot invite or accept. The Share button is hidden. |
| Before the SQL is applied | The app behaves as before and shows no sharing controls. |

## Policy per table

"Member" = owner, editor or viewer of that workspace (directly or through a parent). "Writer" = owner or editor.

| Table | Select | Insert | Update | Delete |
|---|---|---|---|---|
| workspaces | Member | Self as creator; top level, or Writer of the parent | Owner (owner and parent can never change) | Owner |
| collections | Member | Writer | Writer | Writer |
| sources | Member | Writer; file path and collection must belong to the same workspace | Writer, same checks | Writer |
| engineering_claims | Member | Writer; source must be in the same workspace | Writer, same check | Writer |
| engineering_alerts | Member | Writer; claims must be in the same workspace | Writer, same check | Writer |
| source_changes | Member | Writer; source must be in the same workspace | Writer, same check | Writer |
| conversations | Author who is still a Member | Same | Same | Same |
| messages | Author of the conversation who is still a Member | Same | Same | Same |
| storage `sources` files | Member of the workspace in the path | Writer | Writer (old and new path) | Writer |
| workspace_members | No direct access | No direct access | No direct access | No direct access |
| workspace_invitations | No direct access | No direct access | No direct access | No direct access |
| profiles | Unchanged | Unchanged | Unchanged | Unchanged |

Rows in collections, sources, conversations, claims, alerts and source changes cannot be moved to another workspace.
Signed-out visitors get nothing.

## Database functions the app calls (signed-in users only)

| Function | Who |
|---|---|
| `my_workspace_access()` | Anyone, about themselves |
| `list_workspace_people(workspace)` | Member |
| `list_workspace_invitations(workspace)` | Owner |
| `invite_to_workspace(workspace, email, role)` | Owner, not a demo visitor |
| `cancel_invitation(id)` | Owner |
| `preview_invitation(token)` / `accept_invitation(token)` | Signed-in person whose email matches |
| `set_member_role(workspace, user, role)` | Owner |
| `remove_member(workspace, user)` | Owner, or yourself (leave) |

## Tested

- `node supabase/tests/sharing-rls.mjs`: 98 checks on a throwaway in-memory Postgres running every migration, as owner, editor, viewer, stranger, demo guest and signed out, including rollback and re-apply. Needs `@electric-sql/pglite` (see the top of the file).
- `npm test` (Supabase mocked), `npx tsc --noEmit`, `npm run build`.
- Screen walk, desktop and phone, against a local stand-in backed by the same SQL: invite, sign in from the link, join, view-only screens, reuse refused.
- **Not tested:** a real Supabase or Lovable Cloud project, real email sign-up and confirmation, Google sign-in from an invitation link, real file storage.

## Limits and risks

| Risk | Detail |
|---|---|
| AI cost from viewers | The screens hide analyze and re-fetch for viewers, and the database blocks their writes, but a technical viewer could still call those server functions directly and use AI quota. Fixing it means editing `src/lib/*.functions.ts`. |
| One owner | No co-owner and no ownership transfer. |
| Editor-created sub-workspaces | The owner controls them, but they are tied to the editor's account in the database. Deleting that account would delete them. |
| Editors are trusted | An editor can remove or replace sources. There is no undo. |
| Emails visible | People with access see each other's email addresses. |
| Open pages | After a role is lowered, an already open page keeps its buttons until reload. The database refuses the writes. |
| Email confirmation | Keep "confirm email" turned on in sign-in settings; invitations trust the account's email address. |
| Old nesting | A workspace nested under another account's workspace (the old rules allowed it) becomes top level when the SQL runs. |
