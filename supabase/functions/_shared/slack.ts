// Slack: one markdown file per channel-day (threads inlined) + shared files. src.ref = "eng,hardware" or "all". Port of connectors/slack.py.
import { bytes, json, type Listing, type Remote, type Src } from "./types.ts";
const API = "https://slack.com/api";
const DAY = 86400;
const day = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 10);

async function call(token: string, method: string, q: Record<string, string | number> = {}) {
  const d = await json(token, `${API}/${method}?${new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)]))}`);
  if (!d.ok) throw new Error(`slack ${method}: ${d.error}`);
  return d;
}
async function* paged(token: string, method: string, key: string, q: Record<string, string | number>) {
  let cursor = "";
  do {
    const d = await call(token, method, { limit: 200, ...q, ...(cursor ? { cursor } : {}) });
    yield* d[key];
    cursor = d.response_metadata?.next_cursor ?? "";
  } while (cursor);
}
async function channels(token: string, ref: string) {
  const want = ref === "all" ? null : ref.split(",").map((s) => s.trim().replace(/^#/, ""));
  const out: any[] = [];
  for await (const c of paged(token, "conversations.list", "channels", { types: "public_channel,private_channel", exclude_archived: "true" }))
    if (!want || want.includes(c.name) || want.includes(c.id)) out.push(c);
  return out;
}

export async function list(token: string, src: Src): Promise<Listing> {
  const oldest = Number(src.cursor || 0) > 0 ? Number(src.cursor) - DAY : 0, files: Remote[] = [];
  let newest = Number(src.cursor || 0);
  for (const c of await channels(token, src.ref)) {
    const days = new Map<string, any[]>(), readers = c.is_private ? [`members:#${c.name}`] : ["workspace"];
    for await (const m of paged(token, "conversations.history", "messages", { channel: c.id, oldest })) {
      const d = day(Number(m.ts)); days.set(d, [...(days.get(d) ?? []), m]); newest = Math.max(newest, Number(m.ts));
      for (const f of m.files ?? []) files.push({ id: f.id, name: f.name, path: `#${c.name}`, url: f.permalink ?? "", version: f.id, readers, ref: f.url_private_download });
    }
    for (const [d, ms] of days) files.push({ id: `${c.id}:${d}`, name: `${c.name}-${d}.md`, path: `#${c.name}`, url: "", version: `${ms.length}:${ms.reduce((a, m) => m.ts > a ? m.ts : a, "0")}`, readers, ref: "" });
  }
  return { files, full: false, cursor: String(newest || src.cursor || "") };
}

export async function get(token: string, f: Remote): Promise<Uint8Array> {
  if (f.ref) return bytes(token, f.ref);
  const [cid, d] = f.id.split(":"), lo = Date.parse(d + "T00:00:00Z") / 1000, names = new Map<string, string>();
  for await (const u of paged(token, "users.list", "members", {})) names.set(u.id, u.real_name || u.name);
  const who = (id: string) => names.get(id) ?? id, L = [`# #${f.path.slice(1)} ${d}`, ""], ms: any[] = [];
  for await (const m of paged(token, "conversations.history", "messages", { channel: cid, oldest: lo, latest: lo + DAY })) ms.push(m);
  for (const m of ms.sort((a, b) => Number(a.ts) - Number(b.ts))) {
    L.push(`[${new Date(Number(m.ts) * 1000).toISOString().slice(11, 16)}] ${who(m.user ?? "")}: ${m.text ?? ""}`);
    if (m.reply_count) for (const r of (await call(token, "conversations.replies", { channel: cid, ts: m.ts })).messages.slice(1)) L.push(`    > ${who(r.user ?? "")}: ${r.text ?? ""}`);
  }
  return new TextEncoder().encode(L.join("\n"));
}

export async function browse(token: string) {
  return (await channels(token, "all")).map((c) => ({ ref: c.name, name: `#${c.name}${c.is_private ? " (private)" : ""}` }));
}
