# Demo mode ("Try a demo")

## How it works

1. "Try a demo" on the landing page (or the login screen) opens `/demo`.
2. A visitor gets a new Supabase **anonymous** user. A signed-in real account is asked to confirm first, because the demo signs it out on that browser.
3. The browser creates the workspace "Atlas Rover (demo)", reads the 10 files in `public/demo/atlas/` with the app's own extractor, uploads them to the `sources` bucket and inserts sources, claims and alerts.
4. It adds sample sub-workspaces with copies of some files (17 uploads in total).
5. It opens `/app` with a 7-step walkthrough, a "Demo" badge, "Exit demo" and a banner. "Skip tour" or Escape closes it; "Replay tour" in the banner restarts it.

## Workspace tree

| Workspace | Files |
|---|---|
| Atlas Rover (demo) | all 10, plus the 6 alerts |
| - Power & Drive | BOM, MD-300 datasheet |
| - - Battery | battery test plan |
| - Controls & Comms | interface control document, integration test procedure |
| - Thermal & Mechanical | thermal memo, email thread |

Questions and Radar only look inside the selected workspace; a parent does not include its sub-workspaces. That is why the main one keeps all the files and the others hold copies.

Each start is a fresh user and a fresh set of workspaces. The new account also gets the usual empty "Personal" workspace.

## Required setting

**Allow anonymous sign-ins** must be on in the backend's authentication settings (Supabase: Authentication > Sign In / Providers). If the project is managed through Lovable Cloud, look for the same setting there. While it is off, `/demo` shows a "Guest access is not available" message with a login link.

Do not turn on CAPTCHA for sign-ins without changing the code: `/demo` does not send a CAPTCHA token, so the demo would stop working.

## Pre-computed vs live

| Part | Source |
|---|---|
| File text extraction and upload | Live, in the browser |
| Claims, summaries and the 6 alerts | **Pre-computed by hand** in `src/lib/demo-seed.ts` (no AI call) |
| Chat answers | Live AI |
| "Upload the revised spec" | Live: the normal replace path and live analysis |
| Radar review actions, claim edits | Live |

When presenting, don't describe the seeded alerts as detected live.

## Clean up

"Exit demo", or starting a new demo in the same browser, deletes that visitor's files, workspaces and chats (best effort). It does not delete the anonymous user record. Visitors who just close the tab leave everything behind, so purge from time to time.

1. Note the anonymous users' workspace ids (SQL editor):

   ```sql
   select w.id from public.workspaces w join auth.users u on u.id = w.owner_id where u.is_anonymous;
   ```

2. In Storage > `sources`, delete the folders with those ids. Deleting users does not delete stored files.
3. In Authentication > Users, filter anonymous users and delete them (their database rows cascade).

To reset the demo for yourself, press "Exit demo" and start again.

## Updating the demo documents

Edit the files in `public/demo/atlas/`, update `src/lib/demo-seed.ts`, then run `npm test`. The test fails if any evidence quote is no longer in the extracted text. `.gitattributes` keeps these files byte for byte.

The answer key for the demo files is kept out of `public/`, at `demo-files/demo-answer-key.md`.

## Known limits

- **Cost and abuse:** with anonymous sign-ins on, anyone can create a session and use AI features (chat, uploads, analysis, page fetching, scanned-file reading). The 15-question cap is browser-side only and is not security. No server-side limit exists. Watch AI usage and consider turning the setting off outside presentation periods.
- "Nothing you do here is saved" is only fully true after "Exit demo". A closed tab leaves data in the backend until it is purged.
- Replacing the spec removes the seeded alerts tied to its old claims. The live analysis decides which are raised again, so the result can differ from run to run.
- "Recent source changes" needs the `source_changes` migration to be applied.
- If the live analysis fails, the walkthrough says so. Retry with "Reanalyze" in the spec's menu.
- An anonymous visitor who goes to `/login` is sent to `/app`; use "Exit demo" first.
- The walkthrough's progress is stored in the browser (`localStorage`, key `fp-demo`).
