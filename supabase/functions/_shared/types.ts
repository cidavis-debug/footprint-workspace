export type Remote = { id: string; name: string; path: string; url: string; version: string; readers: string[]; mime?: string; ref?: string };
/** `full` = this listing is the whole source (so files missing from it were removed). Incremental providers return full:false and a new cursor. */
export type Listing = { files: Remote[]; full: boolean; cursor?: string };
export type Src = { ref: string; kind: string; cloud_id: string; cursor: string };
export const SUPPORTED = [".pdf", ".docx", ".pptx", ".xlsx", ".csv", ".txt", ".md"];
export const supported = (n: string) => SUPPORTED.some((s) => n.toLowerCase().endsWith(s));

/** fetch with auth, retry on 429/5xx (honours Retry-After). */
export async function api(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });
    const busy = r.status === 429 || r.status >= 500 || (r.status === 403 && /rateLimit|quota/i.test(await r.clone().text())); // Google reports rate limits as 403
    if (busy) {
      const ra = Number(r.headers.get("Retry-After"));
      await new Promise((s) => setTimeout(s, (ra > 0 ? ra : 2 ** i) * 1000));
      continue;
    }
    if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
    return r;
  }
  throw new Error(`${new URL(url).host}: too many retries`);
}
export const json = async (token: string, url: string) => (await api(token, url)).json();
export const bytes = async (token: string, url: string) => new Uint8Array(await (await api(token, url)).arrayBuffer());
