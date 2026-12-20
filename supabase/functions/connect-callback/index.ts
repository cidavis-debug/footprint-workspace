// The provider redirects here (set as the redirect URI). Stores the encrypted token, then sends the user back to the app.
import { createClient } from "npm:@supabase/supabase-js@2";
import { exchange, seal } from "../_shared/oauth.ts";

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
    const { data: c } = await admin.from("connections").insert({ user_id: st.user_id, workspace_id: st.workspace_id, provider: st.provider, account_label: t.account }).select("id").single();
    await admin.from("connection_secrets").insert({ connection_id: c!.id, token_enc: await seal(t) });
    return Response.redirect(`${back}&connected=${c!.id}`, 302);
  } catch (e) { console.error(e); return Response.redirect(`${back}&connect=failed`, 302); }
});
