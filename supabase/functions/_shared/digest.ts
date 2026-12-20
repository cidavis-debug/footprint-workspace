// Pure builder for the "what changed" email. No Deno or Supabase imports so it can be unit-tested with vitest.
export type DigestAlert = { id: string; title: string; severity: string; status: string; created_at: string; workspace: string }
export type DigestChange = { source_title: string; created_at: string; replaces?: string | null; workspace: string }
export type Digest = { subject: string; text: string; html: string; empty: boolean }

const rank = (s: string) => (s === "high" ? 0 : s === "medium" ? 1 : 2);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Everything new since `since` (an ISO time), plus the conflicts still waiting. Returns empty:true when there is nothing to say, so no email is sent. */
export function buildDigest(o: { since: string; appUrl: string; alerts: DigestAlert[]; changes: DigestChange[] }): Digest {
  const after = (iso: string) => iso > o.since;
  const open = o.alerts.filter((a) => a.status === "open" || a.status === "reviewed").sort((a, b) => rank(a.severity) - rank(b.severity));
  const fresh = open.filter((a) => after(a.created_at));
  const changes = o.changes.filter((c) => after(c.created_at));
  if (fresh.length === 0 && changes.length === 0) return { subject: "", text: "", html: "", empty: true };
  const url = `${o.appUrl.replace(/\/$/, "")}/radar`;
  const subject = fresh.length
    ? `${plural(fresh.length, "new conflict", "new conflicts")} in your design files`
    : `${plural(changes.length, "file", "files")} changed in your project`;
  const lines: string[] = [];
  if (fresh.length) { lines.push("New conflicts:"); for (const a of fresh.slice(0, 8)) lines.push(`- ${a.severity.toUpperCase()}: ${a.title} (${a.workspace})`); if (fresh.length > 8) lines.push(`- and ${fresh.length - 8} more`); }
  if (changes.length) { lines.push("", "Files that changed:"); for (const c of changes.slice(0, 8)) lines.push(`- ${c.source_title}${c.replaces ? `, replaces ${c.replaces}` : ""} (${c.workspace})`); }
  lines.push("", `${plural(open.length, "conflict is", "conflicts are")} waiting for a decision: ${url}`);
  const text = lines.join("\n");
  const li = (s: string) => `<li>${esc(s)}</li>`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;color:#1b1f24">` +
    (fresh.length ? `<h3>New conflicts</h3><ul>${fresh.slice(0, 8).map((a) => li(`${a.severity.toUpperCase()}: ${a.title} (${a.workspace})`)).join("")}</ul>` : "") +
    (changes.length ? `<h3>Files that changed</h3><ul>${changes.slice(0, 8).map((c) => li(`${c.source_title}${c.replaces ? `, replaces ${c.replaces}` : ""} (${c.workspace})`)).join("")}</ul>` : "") +
    `<p><a href="${esc(url)}">${esc(plural(open.length, "conflict is", "conflicts are"))} waiting for a decision</a></p></div>`;
  return { subject, text, html, empty: false };
}

/** Is it this person's turn for an email? daily: once a day; weekly: once a week; the first email waits one period. */
export function isDue(pref: string | undefined, last: string | undefined, now: Date): boolean {
  if (pref !== "daily" && pref !== "weekly") return false;
  const gap = pref === "daily" ? 23 * 3600e3 : 6.9 * 24 * 3600e3;
  const t = last ? Date.parse(last) : NaN;
  return Number.isNaN(t) || now.getTime() - t >= gap;
}
