// The provider redirects here (set as the redirect URI). Stores the encrypted token, then sends the user back to the app.
import { createClient } from "npm:@supabase/supabase-js@2";
import * as gmail from "../_shared/gmail.ts";
import { exchange, GMAIL_TAG, seal } from "../_shared/oauth.ts";

Deno.serve(async (req) => {
  const url = new URL(req.url), back = Deno.env.get("APP_URL")! + "/app?sources=true&connections=open";
  const state = url.searchParams.get("state"), code = url.searchParams.get("code");
  if (!state || !code) return Response.redirect(`${back}&connect=cancelled`, 302);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: st } = await admin.from("oauth_states").select("*").eq("state", state).maybeSingle();
  await admin.from("oauth_states").delete().eq("state", state);
  if (!st || Date.now() - Date.parse(st.created_at) > 10 * 60_000) return Response.redirect(`${back}&connect=expired`, 302);
  try {
    const t = await exchange(st.provider, code, st.verifier);
    if (st.provider === "google" && !t.account) { // drive.file has no profile scope; Drive's "about" names the account
      try { const r = await fetch("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)", { headers: { Authorization: `Bearer ${t.access_token}` } }); t.account = (await r.json())?.user?.emailAddress ?? ""; } catch (_) { /* label stays empty */ }
    }
    let provider = st.provider;
    if (provider === "gmail") { // same Google client; kept as provider google (the table only allows four providers) and told apart by its label
      provider = "google";
      try { t.account = (await gmail.email(t.access_token)) + GMAIL_TAG; } catch (_) { t.account = "Gmail" + GMAIL_TAG; }
    }
    const { data: c, error: ce } = await admin.from("connections").insert({ user_id: st.user_id, workspace_id: st.workspace_id, provider, account_label: t.account }).select("id").single();
    if (ce || !c) throw new Error(`save connection: ${ce?.message}`);
    const { error: se } = await admin.from("connection_secrets").insert({ connection_id: c.id, token_enc: await seal(t) });
    if (se) throw new Error(`save token: ${se.message}`);
    return Response.redirect(`${back}&connected=${c.id}`, 302);
  } catch (e) { console.error(e); return Response.redirect(`${back}&connect=failed&why=${encodeURIComponent(String(e instanceof Error ? e.message : e).slice(0, 120))}`, 302); }
});
