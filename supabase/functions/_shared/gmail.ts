// Gmail (read-only): one markdown file per message + its supported attachments as separate files.
// src.ref = "label:<labelId>" or "q:<Gmail search>". Label sources sync incrementally with the history API (cursor "h:<historyId>"); searches use "t:<epoch seconds>".
import { bytes, json, type Listing, type Remote, type Src, supported } from "./types.ts";

const API = "https://gmail.googleapis.com/gmail/v1/users/me";
const FIRST_SYNC_MAX = 150;
const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const text = (s: string) => new TextDecoder().decode(b64url(s));
const header = (m: any, n: string): string => m.payload?.headers?.find((h: any) => h.name.toLowerCase() === n)?.value ?? "";
const slug = (s: string) => s.replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 70) || "(no subject)";
const stripHtml = (h: string) => h.replace(/<(style|script)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, "\n").replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, "\n\n").trim();

function* parts(p: any): Generator<any> { if (!p) return; yield p; for (const c of p.parts ?? []) yield* parts(c); }
const attachments = (m: any) => [...parts(m.payload)].filter((p) => p.filename && p.body?.attachmentId && supported(p.filename));
function body(m: any): string {
  const all = [...parts(m.payload)].filter((p) => p.body?.data && !p.filename);
  const plain = all.filter((p) => p.mimeType === "text/plain").map((p) => text(p.body.data)).join("\n");
  return (plain || all.filter((p) => p.mimeType === "text/html").map((p) => stripHtml(text(p.body.data))).join("\n")).trim();
}
const getMsg = (token: string, id: string) => json(token, `${API}/messages/${id}?format=full`);

async function ids(token: string, src: Src): Promise<{ ids: string[]; cursor: string }> {
  if (src.ref.startsWith("msg:")) return { ids: [src.ref.slice(4)], cursor: "done" }; // one hand-picked email  const label = src.ref.startsWith("label:") ? src.ref.slice(6) : "", q = src.ref.startsWith("q:") ? src.ref.slice(2) : "";
  const profile = await json(token, `${API}/profile`), out = new Set<string>();
  const now = String(Math.floor(Date.now() / 1000));
  if (label && src.cursor.startsWith("h:")) { // incremental: only messages added to this label since the stored historyId
    try {
      let page = "";
      do {
        const d = await json(token, `${API}/history?${new URLSearchParams({ startHistoryId: src.cursor.slice(2), historyTypes: "messageAdded", labelId: label, ...(page ? { pageToken: page } : {}) })}`);
        for (const h of d.history ?? []) for (const a of h.messagesAdded ?? []) out.add(a.message.id);
        page = d.nextPageToken ?? "";
      } while (page);
      return { ids: [...out], cursor: "h:" + profile.historyId };
    } catch (_) { /* history expired (about a week): fall through to a fresh listing */ }
  }
  const after = !label && src.cursor.startsWith("t:") ? ` after:${Number(src.cursor.slice(2)) - 86400}` : "";
  let page = "";
  do {
    const d = await json(token, `${API}/messages?${new URLSearchParams({ maxResults: "100", ...(label ? { labelIds: label } : {}), ...(q ? { q: q + after } : {}), ...(page ? { pageToken: page } : {}) })}`);
    for (const m of d.messages ?? []) { out.add(m.id); if (!src.cursor && out.size >= FIRST_SYNC_MAX) break; }
    page = !src.cursor && out.size >= FIRST_SYNC_MAX ? "" : d.nextPageToken ?? "";
  } while (page);
  return { ids: [...out], cursor: label ? "h:" + profile.historyId : "t:" + now };
}

export async function list(token: string, src: Src): Promise<Listing> {
  const { ids: found, cursor } = await ids(token, src), files: Remote[] = [];
  for (let i = 0; i < found.length; i += 8) {
    await Promise.all(found.slice(i, i + 8).map(async (id) => {
      let m: any; try { m = await getMsg(token, id); } catch (_) { return; } // deleted since listing
      const date = new Date(Number(m.internalDate)).toISOString().slice(0, 10), subject = slug(header(m, "subject")), url = `https://mail.google.com/mail/u/0/#all/${id}`;
      files.push({ id, name: `${date} ${subject}.md`, path: "", url, version: id, readers: ["mailbox"] });
      if (!src.kind.endsWith("-noatt")) for (const p of attachments(m)) files.push({ id: `${id}:${p.partId}`, name: `${date} ${p.filename}`, path: "attachments", url, version: `${id}:${p.partId}`, readers: ["mailbox"], ref: `${id}|${p.partId}` });
    }));
  }
  return { files, full: false, cursor };
}

export async function get(token: string, f: Remote): Promise<Uint8Array> {
  if (f.ref) {
    const [mid, pid] = f.ref.split("|"), m = await getMsg(token, mid), p = [...parts(m.payload)].find((x) => x.partId === pid);
    if (!p?.body?.attachmentId) throw new Error("attachment not found");
    return b64url((await json(token, `${API}/messages/${mid}/attachments/${p.body.attachmentId}`)).data);
  }
  const m = await getMsg(token, f.id), atts = attachments(m).map((p) => p.filename);
  const L = [`# ${header(m, "subject") || "(no subject)"}`, "", `- **From:** ${header(m, "from")}`, `- **To:** ${header(m, "to")}`, ...(header(m, "cc") ? [`- **Cc:** ${header(m, "cc")}`] : []),
    `- **Date:** ${header(m, "date")}`, ...(atts.length ? [`- **Attachments:** ${atts.join(", ")}`] : []), `- **Open in Gmail:** ${f.url}`, "", body(m) || m.snippet || ""];
  return new TextEncoder().encode(L.join("\n"));
}

const SYSTEM = new Set(["INBOX", "STARRED", "IMPORTANT", "SENT"]);
export async function browse(token: string) {
  const d = await json(token, `${API}/labels`);
  return (d.labels as any[]).filter((l) => l.type === "user" || SYSTEM.has(l.id)).sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "system" ? -1 : 1))
    .map((l) => ({ ref: `label:${l.id}`, name: l.type === "system" ? l.name[0] + l.name.slice(1).toLowerCase() : l.name }));
}
export const email = async (token: string): Promise<string> => (await json(token, `${API}/profile`)).emailAddress ?? "";
export { bytes };

export type MailRow = { id: string; from: string; subject: string; date: string; snippet: string; attachments: number };
/** One page of emails for the picker (newest first), for a label and/or a Gmail search. */
export async function messages(token: string, o: { label?: string; q?: string; page?: string }): Promise<{ items: MailRow[]; next: string }> {
  const d = await json(token, `${API}/messages?${new URLSearchParams({ maxResults: "25", ...(o.label ? { labelIds: o.label } : {}), ...(o.q ? { q: o.q } : {}), ...(o.page ? { pageToken: o.page } : {}) })}`);
  const fields = "id,snippet,internalDate,payload(headers,filename,parts(filename,parts(filename,parts(filename))))";
  const ids = (d.messages ?? []) as { id: string }[], items: MailRow[] = [];
  for (let i = 0; i < ids.length; i += 6) { // a few at a time keeps us under Gmail's per-second limit
    items.push(...await Promise.all(ids.slice(i, i + 6).map(async ({ id }) => {
      const m = await json(token, `${API}/messages/${id}?format=full&fields=${encodeURIComponent(fields)}`);
      return { id, from: header(m, "from"), subject: header(m, "subject") || "(no subject)", date: new Date(Number(m.internalDate)).toISOString(), snippet: m.snippet ?? "",
        attachments: [...parts(m.payload)].filter((p) => p.filename).length };
    })));
  }
  return { items, next: d.nextPageToken ?? "" };
}
