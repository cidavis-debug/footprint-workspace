# Turning on shared team access

Do these in order. Step 2 changes your live database.

## 1. Back up
In Lovable Cloud (or the Supabase dashboard), check that a recent database backup or export exists.

## 2. Run the SQL
1. Open `supabase/migrations/20261208000000_workspace_sharing.sql` and copy **all** of it.
2. Open the SQL editor of the project your app uses (Lovable Cloud database view, or Supabase > SQL Editor).
3. Paste and run once. It runs as one block: if anything fails, nothing changes. Copy the error to me.

## 3. Check one setting
Sign-in settings: "Confirm email" should be **on**. The site address and `/login` should be in the allowed redirect URLs (they already are if Google sign-in and sign-up work today).

## 4. Publish the code
Only after step 2, because the site says sharing is included.

```powershell
git -C "C:\Users\camer\Downloads\Midterm_BUAD\shared\footprint-workspace" push origin teams:redesign_claude_v3
```

Then publish from Lovable.

## 5. Try it with two accounts
1. Account A: open a workspace, press **Share**, invite account B's email as Viewer, copy the link.
2. Private window: open the link, sign up or log in as B, press **Join workspace**.
3. B should see it under **Shared with you**, with no upload button, and be able to ask a question.
4. A: change B to Editor. B reloads and can upload.
5. A: remove B. B reloads and no longer sees it.

## Undo
Run `supabase/rollback/20261208000000_workspace_sharing.down.sql` in the same SQL editor. Memberships and invitations are deleted. Workspaces, sources, files and chats are kept, and members' chats stay unreadable to others. Then go back to the previous code version in Lovable.
