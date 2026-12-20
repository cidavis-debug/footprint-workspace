// POST {source_id} (user JWT) or {all:true} (service role, cron). Pulls new/changed Drive files into Storage bucket `connector-files`.
// Runs inside Supabase only: no server to host. Stops at ~100 s and returns {more:true}; call again to continue.
import { createClient } from "npm:@supabase/supabase-js@2";
import * as drive from "../_shared/drive.ts";
import * as microsoft from "../_shared/microsoft.ts";
import * as gmail from "../_shared/gmail.ts";
import * as slack from "../_shared/slack.ts";
import * as atlassian from "../_shared/atlassian.ts";
import type { Listing, Remote, Src } from "../_shared/types.ts";
import { freshToken } from "../_shared/oauth.ts";

const PROVIDERS: Record<string, { list: (t: string, s: Src) => Promise<Listing>; get: (t: string, f: Remote, s: Src) => Promise<Uint8Array> }> = {
  google: drive, microsoft, slack, atlassian,
};
const BUDGET_MS = 100_000;
const hex = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b as BufferSource))].map((x) => x.toString(16).padStart(2, "0")).join("");

function tags(name: string, path: string, provider: string): string[] {
  const s = `${path}/${name}`.toLowerCase(), t: string[] = [], R: [string, RegExp][] = [
    ["bom", /\bbom\b|bill.of.materials/], ["requirements", /requirement|\breq\b|\bsrd\b|specification|\bspec\b|\bicd\b|interface.control/],
    ["design_review", /design.review|\bpdr\b|\bcdr\b|review/], ["meeting_notes", /meeting|minutes|sync.notes|standup|retro/],
    ["test_report", /test.report|test.plan|verification|\bdvt\b|\bevt\b/], ["drawing", /drawing|\bdwg\b|schematic|wiring|harness|pinout/], ["datasheet", /datasheet|data.sheet/]];
  for (const [k, rx] of R) if (rx.test(s)) t.push(k);
  const kind = { slack: "chat", atlassian: "ticket_or_wiki", gmail: "email" }[provider];
  return [...t, ...(kind ? [kind] : []), `src:${provider}`];
}

async function syncSource(admin: any, s: any) {
  const t0 = Date.now(), c = s.connections;
  const P = c.provider === "google" && s.kind.startsWith("gmail") ? gmail : PROVIDERS[c.provider], src: Src = { ref: s.ref, kind: s.kind, cloud_id: s.cloud_id, cursor: s.cursor };
  const token = await freshToken(admin, c.id, c.provider);
  const { files: remote, full, cursor } = await P.list(token, src);
  const { data: have } = await admin.from("synced_files").select("*").eq("source_id", s.id);
  const old = new Map<string, any>((have ?? []).map((r: any) => [r.remote_id, r]));
  const res = { new: [] as string[], changed: [] as string[], removed: [] as string[], unchanged: 0, more: false };
  for (const f of remote) {
    const o = old.get(f.id);
    if (o && o.version === f.version && !o.removed) { res.unchanged++; continue; }
    if (Date.now() - t0 > BUDGET_MS) { res.more = true; continue; }
    const data = await P.get(token, f, src), sha = await hex(data);
    if (o && o.sha256 === sha) { await admin.from("synced_files").update({ version: f.version, removed: false }).match({ source_id: s.id, remote_id: f.id }); res.unchanged++; continue; }
    const rev = (o?.revisions ?? 0) + 1, sp = `${c.workspace_id}/${s.id}/${f.id}/v${rev}-${f.name.replace(/[^\w.\- ]/g, "_")}`;
    const up = await admin.storage.from("connector-files").upload(sp, data, { upsert: true });
    if (up.error) throw up.error;
    await admin.from("synced_files").upsert({ source_id: s.id, remote_id: f.id, name: f.name, path: f.path, url: f.url, version: f.version, sha256: sha, storage_path: sp,
      readers: f.readers, tags: tags(f.name, f.path, P === gmail ? "gmail" : c.provider), removed: false, revisions: rev, updated_at: new Date().toISOString() });
    (o ? res.changed : res.new).push(f.name);   // an old version stays in Storage so the app can diff v1 vs v2
  }
  if (full && !res.more) {
    const seen = new Set(remote.map((f) => f.id));
    for (const o of old.values()) if (!seen.has(o.remote_id) && !o.removed) {
      await admin.from("synced_files").update({ removed: true }).match({ source_id: s.id, remote_id: o.remote_id }); res.removed.push(o.name);
    }
  }
  await admin.from("connection_sources").update({ last_sync_at: new Date().toISOString(), last_error: "", ...(!res.more && cursor !== undefined ? { cursor } : {}) }).eq("id", s.id);
  return res;
}

Deno.serve(async (req) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json(), auth = req.headers.get("Authorization") ?? "";
  const service = auth === `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`;
  let sources: any[];
  if (body.all && service) {
    sources = (await admin.from("connection_sources").select("*, connections(id, provider, workspace_id, status)").eq("enabled", true)).data ?? [];
    sources = sources.filter((s) => s.connections.status === "active");
  } else {
    const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data } = await user.from("connection_sources").select("*, connections(id, provider, workspace_id, status)").eq("id", body.source_id).single(); // RLS: owner only
    if (!data) return new Response("not found", { status: 404, headers: cors });
    sources = [data];
  }
  const out: Record<string, unknown> = {};
  for (const s of sources) {
    try { out[s.id] = await syncSource(admin, s); }
    catch (e) { await admin.from("connection_sources").update({ last_error: String(e).slice(0, 300) }).eq("id", s.id); out[s.id] = { error: String(e).slice(0, 200) }; }
  }
  return Response.json(body.source_id ? out[body.source_id] : out, { headers: cors });
});
