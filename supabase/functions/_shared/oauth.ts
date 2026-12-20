// Shared by the three functions. Mirrors src/footprint_harness/connectors/oauth_flow.py (same scopes, same URLs).
export const PROVIDERS: Record<string, any> = {
  google: { auth: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token",
    scope: "https://www.googleapis.com/auth/drive.file", extra: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" } },
  gmail: { auth: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token", credsOf: "google",
    scope: "https://www.googleapis.com/auth/gmail.readonly", extra: { access_type: "offline", prompt: "consent" } }, // read-only; stored as provider google, label "<email> · Gmail"
  microsoft: { auth: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize", token: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    scope: "offline_access User.Read Files.Read.All Sites.Read.All Team.ReadBasic.All", extra: { prompt: "select_account" } },
  slack: { auth: "https://slack.com/oauth/v2/authorize", token: "https://slack.com/api/oauth.v2.access",
    userScope: "channels:read,groups:read,channels:history,groups:history,files:read,users:read", extra: {} },
  atlassian: { auth: "https://auth.atlassian.com/authorize", token: "https://auth.atlassian.com/oauth/token", json: true,
    scope: "offline_access read:jira-work read:confluence-content.all read:confluence-space.summary read:me", extra: { audience: "api.atlassian.com", prompt: "consent" } },
};
export const creds = (p: string) => { const k = (PROVIDERS[p]?.credsOf ?? p).toUpperCase(); return { id: Deno.env.get(`${k}_CLIENT_ID`)!, secret: Deno.env.get(`${k}_CLIENT_SECRET`)! }; };
export const GMAIL_TAG = " · Gmail";
export const redirectUri = (p: string) => `${Deno.env.get("SUPABASE_URL")}/functions/v1/connect-callback`;

const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function key() {
  return crypto.subtle.importKey("raw", unb64(Deno.env.get("CONNECTOR_TOKEN_KEY")!), "AES-GCM", false, ["encrypt", "decrypt"]); // 32 random bytes, base64
}
export async function seal(o: unknown) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), new TextEncoder().encode(JSON.stringify(o)));
  return b64(iv) + "." + b64(ct);
}
export async function open(s: string) {
  const [iv, ct] = s.split(".");
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await key(), unb64(ct))));
}
export async function pkce() {
  const v = b64(crypto.getRandomValues(new Uint8Array(36))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
  return { verifier: v, challenge: b64(h).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "") };
}
async function tokenCall(p: string, form: Record<string, string>) {
  const cfg = PROVIDERS[p];
  const r = await fetch(cfg.token, cfg.json
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) }
    : { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) });
  const d = await r.json();
  if (d.error || d.ok === false) throw new Error(`${p} token: ${d.error}`);
  const u = p === "slack" ? d.authed_user : d;
  return { access_token: u.access_token, refresh_token: u.refresh_token ?? "", expires_at: u.expires_in ? Date.now() / 1000 + u.expires_in : 0,
    account: p === "slack" ? d.team?.name ?? "" : "" };
}
export const exchange = (p: string, code: string, verifier: string) => { const c = creds(p);
  return tokenCall(p, { client_id: c.id, client_secret: c.secret, code, redirect_uri: redirectUri(p), grant_type: "authorization_code", ...(p === "slack" ? {} : { code_verifier: verifier }) }); };
/** Valid access token for a connection; refreshes and re-seals when within 60 s of expiry. */
export async function freshToken(admin: any, connectionId: string, p: string): Promise<string> {
  const { data } = await admin.from("connection_secrets").select("token_enc").eq("connection_id", connectionId).single();
  let t = await open(data.token_enc);
  if (t.expires_at && t.expires_at - 60 < Date.now() / 1000) {
    const c = creds(p);
    try { t = { ...(await tokenCall(p, { client_id: c.id, client_secret: c.secret, refresh_token: t.refresh_token, grant_type: "refresh_token" })), refresh_token: t.refresh_token }; }
    catch (e) { await admin.from("connections").update({ status: "needs_reauth" }).eq("id", connectionId); throw e; }
    await admin.from("connection_secrets").update({ token_enc: await seal(t), updated_at: new Date().toISOString() }).eq("connection_id", connectionId);
  }
  return t.access_token;
}
