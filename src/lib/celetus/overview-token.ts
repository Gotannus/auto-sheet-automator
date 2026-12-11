// Short-lived session token for the Visão Geral (pure, Web Crypto only).
// Format: base64url(JSON {exp}) + "." + base64url(HMAC-SHA256(payload, key)).
// The key is derived on the server from server-only secrets; nothing here holds a PIN.

export const OVERVIEW_TOKEN_TTL_MS = 30 * 60 * 1000;

const enc = new TextEncoder();

function b64url(bytes: Uint8Array) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(s: string) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function hmac(key: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}

/** Constant-time comparison of two strings (length leak only). */
export async function safeEqual(a: string, b: string) {
  const salt = "visao-geral-compare";
  const [x, y] = await Promise.all([hmac(salt, a), hmac(salt, b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!;
  return diff === 0;
}

export async function signOverviewToken(key: string, now = Date.now(), ttlMs = OVERVIEW_TOKEN_TTL_MS) {
  const payload = b64url(enc.encode(JSON.stringify({ exp: now + ttlMs })));
  const sig = b64url(await hmac(key, payload));
  return { token: `${payload}.${sig}`, expiresAt: now + ttlMs };
}

export async function verifyOverviewToken(key: string, token: unknown, now = Date.now()) {
  if (typeof token !== "string" || token.length > 512) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return false;
  const expected = b64url(await hmac(key, payload));
  if (!(await safeEqual(expected, sig))) return false;
  try {
    const { exp } = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as { exp?: number };
    return typeof exp === "number" && exp > now;
  } catch {
    return false;
  }
}

/** Failed-attempt limiter: per client and global, in a sliding window. */
export function createAttemptLimiter(opts: { perClient: number; global: number; windowMs: number }) {
  const fails = new Map<string, number[]>();
  const prune = (k: string, now: number) => {
    const list = (fails.get(k) ?? []).filter((t) => now - t < opts.windowMs);
    if (list.length) fails.set(k, list);
    else fails.delete(k);
    return list;
  };
  return {
    /** Milliseconds until this client may try again; 0 when allowed. */
    blockedFor(client: string, now = Date.now()) {
      const mine = prune(client, now);
      const all = prune("*", now);
      const wait = (list: number[], max: number) =>
        list.length >= max ? opts.windowMs - (now - list[list.length - max]!) : 0;
      return Math.max(wait(mine, opts.perClient), wait(all, opts.global));
    },
    fail(client: string, now = Date.now()) {
      for (const k of [client, "*"]) fails.set(k, [...prune(k, now), now]);
    },
    reset(client: string) {
      fails.delete(client);
    },
  };
}
