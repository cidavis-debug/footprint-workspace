// POST {connection_id, parent?} (user JWT) -> [{ref,name}] choices for the in-app source chooser (Teams drives, Slack channels, Jira projects, Confluence spaces).
// Atlassian: call with no parent to get sites [{cloud_id,name}], then {parent: cloud_id, kind: "jira"|"confluence"}. Google uses the Picker instead.
import { createClient } from "npm:@supabase/supabase-js@2";
import * as atlassian from "../_shared/atlassian.ts";
import * as microsoft from "../_shared/microsoft.ts";
import * as gmail from "../_shared/gmail.ts";
import * as slack from "../_shared/slack.ts";
import { freshToken, GMAIL_TAG } from "../_shared/oauth.ts";

Deno.serve(async (req) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { connection_id, parent, kind, mode, label, q, page } = await req.json();
  const { data: c } = await user.from("connections").select("id, provider, account_label").eq("id", connection_id).single(); // RLS: owner only
  if (!c) return new Response("not found", { status: 404, headers: cors });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  try { // always answer with CORS headers, even on failure, so the app can show a useful message
  const t = await freshToken(admin, c.id, c.provider);
  if (mode === "messages" && c.provider === "google") return Response.json(await gmail.messages(t, { label, q, page }), { headers: cors });
  const out = c.provider === "google" ? (c.account_label.endsWith(GMAIL_TAG) ? await gmail.browse(t) : []) : c.provider === "microsoft" ? await microsoft.browse(t) : c.provider === "slack" ? await slack.browse(t)
    : c.provider === "atlassian" ? (parent ? await atlassian.browse(t, parent, kind) : await atlassian.sites(t)) : [];
  return Response.json(out, { headers: cors });
  } catch (e) { console.error(e); return Response.json({ error: String(e instanceof Error ? e.message : e).slice(0, 200) }, { headers: cors }); }
});
