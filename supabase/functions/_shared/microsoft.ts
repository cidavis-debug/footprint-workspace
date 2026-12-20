// SharePoint / OneDrive / Teams files via Graph. src.ref = "<driveId>" or "<driveId>/<folderItemId>". Port of connectors/graph.py (listing; the version is the eTag).
import { bytes, json, type Listing, type Remote, supported, type Src } from "./types.ts";
const API = "https://graph.microsoft.com/v1.0";

export async function list(token: string, src: Src): Promise<Listing> {
  const [drive, root] = src.ref.split("/"), out: Remote[] = [], stack: [string, string][] = [[root ?? "root", ""]];
  while (stack.length) {
    const [id, base] = stack.pop()!;
    let url: string | undefined = `${API}/drives/${drive}/items/${id}/children?$top=200`;
    while (url) {
      const d = await json(token, url);
      for (const x of d.value) {
        if (x.folder) stack.push([x.id, `${base}/${x.name}`.replace(/^\//, "")]);
        else if (supported(x.name)) out.push({ id: x.id, name: x.name, path: base, url: x.webUrl ?? "", version: x.eTag ?? x.lastModifiedDateTime, readers: [], ref: drive });
      }
      url = d["@odata.nextLink"];
    }
  }
  return { files: out, full: true };
}
export const get = (token: string, f: Remote) => bytes(token, `${API}/drives/${f.ref}/items/${encodeURIComponent(f.id)}/content`);

/** For the in-app chooser: Teams the user is in, with each team's file drive. */
export async function browse(token: string) {
  const teams = (await json(token, `${API}/me/joinedTeams`)).value;
  const out = [];
  for (const t of teams) { try { out.push({ ref: (await json(token, `${API}/groups/${t.id}/drive`)).id, name: `${t.displayName} (Teams files)` }); } catch { /* team without a files drive */ } }
  try { out.unshift({ ref: (await json(token, `${API}/me/drive`)).id, name: "My OneDrive" }); } catch { /* none */ }
  return out;
}
