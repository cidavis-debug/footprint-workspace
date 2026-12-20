// POST {provider, workspace_id} with the user's Supabase JWT -> {url}. The browser then does window.location = url.
import { createClient } from "npm:@supabase/supabase-js@2";
import { creds, pkce, PROVIDERS, redirectUri } from "../_shared/oauth.ts";

Deno.serve(async (req) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization")! } } });
  const { data: { user: u } } = await user.auth.getUser();
  if (!u) return new Response("unauthorized", { status: 401, headers: cors });
  const { provider, workspace_id } = await req.json();
  const cfg = PROVIDERS[provider];
  if (!cfg) return new Response("unknown provider", { status: 400, headers: cors });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const state = crypto.randomUUID(), { verifier, challenge } = await pkce();
  await admin.from("oauth_states").insert({ state, user_id: u.id, workspace_id, provider, verifier });
  const q = new URLSearchParams({ client_id: creds(provider).id, redirect_uri: redirectUri(provider), response_type: "code", state, ...cfg.extra });
  if (provider === "slack") q.set("user_scope", cfg.userScope); else { q.set("scope", cfg.scope); q.set("code_challenge", challenge); q.set("code_challenge_method", "S256"); }
  return Response.json({ url: `${cfg.auth}?${q}` }, { headers: cors });
});
