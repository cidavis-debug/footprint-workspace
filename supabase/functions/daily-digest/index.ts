// POST (service role, from cron): emails each person who switched on "Email me a summary" what changed since their last email.
// Opt-in lives in the person's account data (digest: "daily" | "weekly" | "off"), so no table is needed.
// Secrets to set before use: RESEND_API_KEY, DIGEST_FROM (e.g. "Footprint <updates@yourdomain.com>"), APP_URL. Nothing is sent without them.
import { createClient } from "npm:@supabase/supabase-js@2";
import { buildDigest, isDue, type DigestAlert, type DigestChange } from "../_shared/digest.ts";

Deno.serve(async (req) => {
  const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("DIGEST_FROM"), appUrl = Deno.env.get("APP_URL");
  if (!key || !from || !appUrl) return new Response(JSON.stringify({ error: "not_configured" }), { status: 503 });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  if (req.headers.get("authorization") !== `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`) return new Response("forbidden", { status: 403 });
  const now = new Date(), sent: string[] = [];
  const { data: page } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  for (const u of page?.users ?? []) {
    const m = (u.user_metadata ?? {}) as { digest?: string; digest_last?: string };
    if (!u.email || !isDue(m.digest, m.digest_last, now)) continue;
    const since = m.digest_last ?? new Date(now.getTime() - (m.digest === "weekly" ? 7 : 1) * 86400e3).toISOString();
    const { data: ws } = await admin.from("workspaces").select("id, name").eq("owner_id", u.id);
    const ids = (ws ?? []).map((w: { id: string }) => w.id), name = new Map((ws ?? []).map((w: { id: string; name: string }) => [w.id, w.name]));
    if (!ids.length) continue;
    const { data: al } = await admin.from("engineering_alerts").select("id, title, severity, status, created_at, workspace_id").in("workspace_id", ids);
    const { data: ch } = await admin.from("source_changes").select("source_title, created_at, diff, workspace_id").in("workspace_id", ids).gt("created_at", since);
    const alerts: DigestAlert[] = (al ?? []).map((a: any) => ({ ...a, workspace: name.get(a.workspace_id) ?? "" }));
    const changes: DigestChange[] = (ch ?? []).map((c: any) => ({ source_title: c.source_title, created_at: c.created_at, replaces: c.diff?.replaces ?? null, workspace: name.get(c.workspace_id) ?? "" }));
    const d = buildDigest({ since, appUrl, alerts, changes });
    if (d.empty) continue;
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: [u.email], subject: d.subject, text: d.text, html: d.html }) });
    if (r.ok) { sent.push(u.id); await admin.auth.admin.updateUserById(u.id, { user_metadata: { ...(u.user_metadata ?? {}), digest_last: now.toISOString() } }); }
  }
  return new Response(JSON.stringify({ sent: sent.length }), { headers: { "Content-Type": "application/json" } });
});
