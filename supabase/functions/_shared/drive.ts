// Google Drive folder listing/export. Port of connectors/gdrive.py. Version = md5 or modifiedTime, so unchanged files are never downloaded.
import { bytes, json, type Listing, type Remote, supported } from "./types.ts";

const API = "https://www.googleapis.com/drive/v3";
const OFFICE = "application/vnd.openxmlformats-officedocument.";
const EXPORT: Record<string, [string, string]> = {
  "application/vnd.google-apps.document": [OFFICE + "wordprocessingml.document", ".docx"],
  "application/vnd.google-apps.spreadsheet": [OFFICE + "spreadsheetml.sheet", ".xlsx"],
  "application/vnd.google-apps.presentation": [OFFICE + "presentationml.presentation", ".pptx"],
};
const FIELDS = "id,name,mimeType,modifiedTime,md5Checksum,webViewLink,permissions(type,emailAddress,domain)";

const remote = (x: any, base: string): Remote | null => {
  let name: string = x.name; const ex = EXPORT[x.mimeType];
  if (ex && !name.toLowerCase().endsWith(ex[1])) name += ex[1];
  if (!supported(name)) return null;
  return { id: x.id, name, path: base, url: x.webViewLink ?? "", version: x.md5Checksum ?? x.modifiedTime, mime: x.mimeType,
    readers: (x.permissions ?? []).map((p: any) => p.emailAddress ?? p.domain ?? p.type) };
};

export async function list(token: string, src: { ref: string; kind?: string }): Promise<Listing> {
  if (src.kind === "file") { // one picked file rather than a folder
    const x = await json(token, `${API}/files/${src.ref}?${new URLSearchParams({ fields: FIELDS, supportsAllDrives: "true" })}`);
    const r = remote(x, "");
    return { files: r ? [r] : [], full: true };
  }
  const out: Remote[] = [], stack: [string, string][] = [[src.ref, ""]];
  while (stack.length) {
    const [fid, base] = stack.pop()!;
    let page = "";
    do {
      const q = new URLSearchParams({ q: `'${fid}' in parents and trashed=false`, pageSize: "100", fields: `nextPageToken,files(${FIELDS})`,
        supportsAllDrives: "true", includeItemsFromAllDrives: "true", ...(page ? { pageToken: page } : {}) });
      const d = await json(token, `${API}/files?${q}`);
      for (const x of d.files) {
        if (x.mimeType === "application/vnd.google-apps.folder") { stack.push([x.id, `${base}/${x.name}`.replace(/^\//, "")]); continue; }
        const r = remote(x, base);
        if (r) out.push(r);
      }
      page = d.nextPageToken ?? "";
    } while (page);
  }
  return { files: out, full: true };
}

export function get(token: string, f: Remote): Promise<Uint8Array> {
  const ex = EXPORT[f.mime ?? ""];
  return bytes(token, ex ? `${API}/files/${f.id}/export?mimeType=${encodeURIComponent(ex[0])}` : `${API}/files/${f.id}?alt=media&supportsAllDrives=true`);
}
