// POST {connection_id} -> {access_token} for the owner only, used by the browser Drive Picker. Short-lived; never returns the refresh token.
import { createClient } from "npm:@supabase/supabase-js@2";
import { freshToken } from "../_shared/oauth.ts";

Deno.serve(async (req) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { connection_id } = await req.json();
  const { data: c } = await user.from("connections").select("id, provider").eq("id", connection_id).single(); // RLS: owner only
  if (!c || c.provider !== "google") return new Response("not found", { status: 404, headers: cors });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return Response.json({ access_token: await freshToken(admin, c.id, c.provider) }, { headers: cors });
});
