// Régie : petit serveur Cloudflare qui parle à Enable Banking pour la synchro bancaire.
// Il garde la clé privée (secret EB_PRIVATE_KEY) et signe les demandes. Il ne stocke rien.
// Secrets à créer dans Cloudflare : EB_APP_ID, EB_PRIVATE_KEY, SYNC_CODE.
// Variable facultative : ALLOWED_ORIGIN (par défaut https://eddy-lav.github.io).

const API = "https://api.enablebanking.com";
// seules ces demandes passent (lecture des comptes uniquement)
const ALLOWED = [
  ["GET", /^\/aspsps$/],
  ["POST", /^\/auth$/],
  ["POST", /^\/sessions$/],
  ["GET", /^\/sessions\/[\w-]+$/],
  ["GET", /^\/accounts\/[\w-]+\/(transactions|balances|details)$/],
];

const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlStr = s => b64url(new TextEncoder().encode(s));

// DER : longueur et enveloppe, pour transformer une clé « RSA PRIVATE KEY » (PKCS#1) en PKCS#8
function derLen(n) { if (n < 128) return [n]; const b = []; while (n) { b.unshift(n & 255); n >>= 8; } return [0x80 | b.length, ...b]; }
function der(tag, bytes) { return [tag, ...derLen(bytes.length), ...bytes]; }
export function pemToPkcs8(pem) {
  const body = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const raw = Uint8Array.from(atob(body), c => c.charCodeAt(0));
  if (!/BEGIN RSA PRIVATE KEY/.test(pem)) return raw.buffer;
  const algo = der(0x30, [0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]);
  return new Uint8Array(der(0x30, [0x02, 0x01, 0x00, ...algo, ...der(0x04, [...raw])])).buffer;
}

let keyCache = null;
export async function makeJwt(appId, pem, now = Math.floor(Date.now() / 1000)) {
  if (!keyCache || keyCache.pem !== pem) {
    const key = await crypto.subtle.importKey("pkcs8", pemToPkcs8(pem), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    keyCache = { pem, key };
  }
  const head = b64urlStr(JSON.stringify({ typ: "JWT", alg: "RS256", kid: appId }));
  const body = b64urlStr(JSON.stringify({ iss: "enablebanking.com", aud: "api.enablebanking.com", iat: now, exp: now + 3600 }));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", keyCache.key, new TextEncoder().encode(head + "." + body));
  return head + "." + body + "." + b64url(sig);
}

export default {
  async fetch(req, env) {
    const origin = env.ALLOWED_ORIGIN || "https://eddy-lav.github.io";
    const cors = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Regie-Code",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin",
    };
    const reply = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json" } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (!env.SYNC_CODE || req.headers.get("X-Regie-Code") !== env.SYNC_CODE) return reply(401, { error: "code" });
    if (!env.EB_APP_ID || !env.EB_PRIVATE_KEY) return reply(500, { error: "config" });
    const url = new URL(req.url);
    if (url.pathname === "/ping") return reply(200, { ok: true });
    if (!ALLOWED.some(([m, re]) => m === req.method && re.test(url.pathname))) return reply(404, { error: "route" });
    let jwt;
    try { jwt = await makeJwt(env.EB_APP_ID.trim(), env.EB_PRIVATE_KEY); }
    catch (e) { return reply(500, { error: "key", detail: String(e && e.message || e) }); }
    const r = await fetch(API + url.pathname + url.search, {
      method: req.method,
      headers: { Authorization: "Bearer " + jwt, "Content-Type": "application/json" },
      body: req.method === "POST" ? await req.text() : undefined,
    });
    return new Response(await r.text(), { status: r.status, headers: { ...cors, "Content-Type": "application/json" } });
  },
};
