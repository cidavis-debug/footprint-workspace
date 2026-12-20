// Run: deno test --allow-env app_connectors/functions/_shared/providers_test.ts  (fetch is stubbed; no network)
import * as drive from "./drive.ts";
import * as microsoft from "./microsoft.ts";
import * as slack from "./slack.ts";
import * as atlassian from "./atlassian.ts";

function stub(routes: Record<string, unknown>) {
  globalThis.fetch = ((url: string | URL | Request) => {
    const u = String(url);
    const k = Object.keys(routes).find((x) => u.includes(x));
    if (!k) throw new Error("unexpected " + u);
    const v = routes[k];
    return Promise.resolve(v instanceof Uint8Array ? new Response(v as unknown as BodyInit) : Response.json(v));
  }) as typeof fetch;
}
const eq = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`); };
const text = (b: Uint8Array) => new TextDecoder().decode(b);

Deno.test("drive lists folders recursively and exports Google Docs", async () => {
  stub({ "%27root%27": { files: [{ id: "F", name: "Specs", mimeType: "application/vnd.google-apps.folder" }] },
         "%27F%27": { files: [{ id: "1", name: "Plan", mimeType: "application/vnd.google-apps.document", modifiedTime: "t", permissions: [{ type: "user", emailAddress: "a@x.com" }] },
                              { id: "2", name: "pic.png", mimeType: "image/png" }] } });
  const l = await drive.list("tok", { ref: "root" });
  eq(l.files.map((f) => [f.name, f.path, f.readers]), [["Plan.docx", "Specs", ["a@x.com"]]]);
  stub({ "/export?": new Uint8Array([1, 2]) });
  eq((await drive.get("tok", l.files[0])).length, 2);
});

Deno.test("microsoft lists a Teams drive", async () => {
  stub({ "/items/root/children": { value: [{ id: "i1", name: "Spec.docx", eTag: "e1", webUrl: "W" }, { id: "d", name: "Sub", folder: {} }, { id: "i2", name: "pic.png" }] },
         "/items/d/children": { value: [{ id: "i3", name: "BOM.xlsx", eTag: "e2" }] } });
  const l = await microsoft.list("t", { ref: "D1", kind: "", cloud_id: "", cursor: "" });
  eq(l.files.map((f) => [f.name, f.path]), [["Spec.docx", ""], ["BOM.xlsx", "Sub"]]);
});

Deno.test("slack builds channel-day files and renders threads", async () => {
  const msgs = [{ ts: "1766000000.0", user: "U1", text: "Motor bus is 24V", reply_count: 1 }, { ts: "1766000100.0", user: "U2", text: "x", files: [{ id: "FL", name: "pinout.pdf", url_private_download: "https://f/p" }] }];
  stub({ "conversations.list": { ok: true, channels: [{ id: "C1", name: "eng" }, { id: "C2", name: "random" }] }, "conversations.history": { ok: true, messages: msgs } });
  const l = await slack.list("t", { ref: "eng", kind: "", cloud_id: "", cursor: "" });
  eq(l.files.map((f) => f.name), ["pinout.pdf", "eng-2025-12-17.md"]);
  eq(l.cursor, "1766000100");
  stub({ "users.list": { ok: true, members: [{ id: "U1", name: "ann", real_name: "Ann" }] }, "conversations.history": { ok: true, messages: msgs },
         "conversations.replies": { ok: true, messages: [msgs[0], { user: "U2", text: "datasheet says 12V" }] } });
  const t = text(await slack.get("t", l.files[1]));
  if (!t.includes("Ann: Motor bus is 24V") || !t.includes("> U2: datasheet says 12V")) throw new Error(t);
});

Deno.test("jira issue + attachment, confluence page", async () => {
  const adf = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Use 12V motor" }] }] };
  const src = { ref: "ATL", kind: "jira", cloud_id: "CID", cursor: "" };
  stub({ "/search/jql": { isLast: true, issues: [{ key: "ATL-1", fields: { updated: "2026-12-01T10:00:00.000+0000", project: { key: "ATL" }, attachment: [{ id: "9", filename: "bom.xlsx", content: "https://a/9" }] } }] } });
  const l = await atlassian.list("t", src);
  eq([l.files.map((f) => f.name), l.cursor], [["ATL-1.md", "bom.xlsx"], "2026-12-01 10:00"]);
  stub({ "/issue/ATL-1": { fields: { summary: "Motor", issuetype: { name: "Bug" }, status: { name: "Open" }, description: adf, labels: ["emi"],
    comment: { comments: [{ author: { displayName: "Ann" }, created: "2026-12-02", body: adf }] }, issuelinks: [{ type: { outward: "blocks" }, outwardIssue: { key: "ATL-2" } }] } } });
  const t = text(await atlassian.get("t", l.files[0], src));
  if (!t.includes("Use 12V motor") || !t.includes("blocks ATL-2") || !t.includes("Comment by Ann")) throw new Error(t);
  stub({ "content/search": { results: [{ id: "5", title: "Power/Budget", version: { when: "2026-12-03T09:00:00Z", number: 4 }, space: { key: "ENG" } }] },
         "/content/5": { title: "Power/Budget", body: { storage: { value: "<h1>Rails</h1><p>Main bus 24&nbsp;V</p>" } } } });
  const c = { ref: "ENG", kind: "confluence", cloud_id: "CID", cursor: "" }, cl = await atlassian.list("t", c);
  eq(cl.files[0].name, "Power-Budget.md");
  if (!text(await atlassian.get("t", cl.files[0], c)).includes("Main bus 24 V")) throw new Error("html");
});
