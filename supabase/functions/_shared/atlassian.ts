// Jira issues and Confluence pages as markdown (+ Jira attachments). Calls go through api.atlassian.com with the OAuth token.
// src.kind = "jira" (ref = "ABC,DEF" project keys) or "confluence" (ref = space keys); src.cloud_id from accessible-resources. Port of connectors/atlassian.py.
import { bytes, json, type Listing, type Remote, type Src } from "./types.ts";

const adf = (n: any): string => typeof n === "string" || n == null ? n ?? "" :
  (n.type === "text" ? n.text ?? "" : (n.content ?? []).map(adf).join("")) + (["paragraph", "heading", "listItem", "tableRow"].includes(n.type) ? "\n" : "");
const htmlText = (s: string) => s.replace(/<\/(p|h\d|li|tr|div)>|<br\s*\/?>/g, "\n").replace(/<\/t[dh]>/g, " | ").replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\n{3,}/g, "\n\n").trim();
const base = (s: Src) => `https://api.atlassian.com/ex/${s.kind}/${s.cloud_id}`;
const stamp = (iso: string) => iso.slice(0, 16).replace("T", " ");

export async function list(token: string, src: Src): Promise<Listing> {
  const files: Remote[] = [];
  let newest = src.cursor;
  if (src.kind === "jira") {
    const keys = src.ref.split(",").map((k) => k.trim());
    const jql = `project in (${keys.join(",")})${src.cursor ? ` AND updated >= "${src.cursor}"` : ""} ORDER BY updated ASC`;
    let next = "";
    do {
      const q = new URLSearchParams({ jql, maxResults: "100", fields: "summary,updated,attachment,project", ...(next ? { nextPageToken: next } : {}) });
      const d = await json(token, `${base(src)}/rest/api/3/search/jql?${q}`);
      for (const i of d.issues) {
        const f = i.fields, p = f.project.key, readers = [`project:${p}`];
        files.push({ id: i.key, name: `${i.key}.md`, path: p, url: "", version: f.updated, readers });
        for (const a of f.attachment ?? []) files.push({ id: `${i.key}:${a.id}`, name: a.filename, path: p, url: "", version: a.id, readers, ref: a.content });
        if (stamp(f.updated) > newest) newest = stamp(f.updated);
      }
      next = d.isLast ? "" : d.nextPageToken ?? "";
    } while (next);
  } else {
    const cql = `space in (${src.ref.split(",").map((k) => `'${k.trim()}'`).join(",")}) AND type = page${src.cursor ? ` AND lastmodified >= "${src.cursor}"` : ""}`;
    for (let start = 0;; start += 100) {
      const d = await json(token, `${base(src)}/wiki/rest/api/content/search?${new URLSearchParams({ cql, limit: "100", start: String(start), expand: "version,space" })}`);
      for (const p of d.results) {
        files.push({ id: p.id, name: `${p.title.replace(/\//g, "-")}.md`, path: p.space.key, url: "", version: String(p.version.number), readers: [`space:${p.space.key}`] });
        if (stamp(p.version.when) > newest) newest = stamp(p.version.when);
      }
      if (d.results.length < 100) break;
    }
  }
  return { files, full: false, cursor: newest };
}

export async function get(token: string, f: Remote, src: Src): Promise<Uint8Array> {
  if (f.ref) return bytes(token, f.ref);
  if (src.kind === "confluence") {
    const p = await json(token, `${base(src)}/wiki/rest/api/content/${f.id}?expand=body.storage`);
    return new TextEncoder().encode(`# ${p.title}\n\n${htmlText(p.body.storage.value)}`);
  }
  const x = (await json(token, `${base(src)}/rest/api/3/issue/${f.id}?fields=summary,status,priority,issuetype,description,comment,issuelinks,labels`)).fields;
  const L = [`# ${f.id}: ${x.summary}`, `Type: ${x.issuetype.name}  Status: ${x.status.name}  Priority: ${x.priority?.name ?? ""}`, `Labels: ${(x.labels ?? []).join(", ")}`, "", adf(x.description).trim(), ""];
  for (const k of x.issuelinks ?? []) { const o = k.outwardIssue ?? k.inwardIssue; L.push(`Link: ${k.outwardIssue ? k.type.outward : k.type.inward} ${o.key}`); }
  for (const c of x.comment?.comments ?? []) L.push("", `Comment by ${c.author.displayName} (${c.created.slice(0, 10)}): ${adf(c.body).trim()}`);
  return new TextEncoder().encode(L.join("\n"));
}

/** For the in-app chooser: the user's Atlassian sites; then projects (jira) or spaces (confluence) of the chosen site. */
export async function sites(token: string) {
  return (await json(token, "https://api.atlassian.com/oauth/token/accessible-resources")).map((s: any) => ({ cloud_id: s.id, name: s.name }));
}
export async function browse(token: string, cloud_id: string, kind: "jira" | "confluence") {
  if (kind === "jira") return (await json(token, `https://api.atlassian.com/ex/jira/${cloud_id}/rest/api/3/project/search?maxResults=100`)).values.map((p: any) => ({ ref: p.key, name: `${p.name} (${p.key})` }));
  return (await json(token, `https://api.atlassian.com/ex/confluence/${cloud_id}/wiki/rest/api/space?limit=100`)).results.map((s: any) => ({ ref: s.key, name: s.name }));
}
