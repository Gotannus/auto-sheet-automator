// Server-only: checks a page PIN against a server secret and issues/validates
// short session tokens. No PIN ever ships to the browser.
//   scope "visao-geral" -> secret VISAO_GERAL_PIN  (Visão Geral)
//   scope "tannus"      -> secret TANNUS_PIN       (lista/criação de empresas)
import process from "node:process";
import { getRequest } from "@tanstack/react-start/server";
import {
  createAttemptLimiter,
  safeEqual,
  signOverviewToken,
  verifyOverviewToken,
} from "@/lib/celetus/overview-token";

export type PinScope = "visao-geral" | "tannus";
export const PIN_REQUIRED = "PIN_REQUIRED";

const SECRET_NAME: Record<PinScope, string> = {
  "visao-geral": "VISAO_GERAL_PIN",
  tannus: "TANNUS_PIN",
};

// Per server instance (Workers isolate): 5 wrong tries per client or 20 overall per 15 min.
const limiters = {
  "visao-geral": createAttemptLimiter({ perClient: 5, global: 20, windowMs: 15 * 60 * 1000 }),
  tannus: createAttemptLimiter({ perClient: 5, global: 20, windowMs: 15 * 60 * 1000 }),
} satisfies Record<PinScope, ReturnType<typeof createAttemptLimiter>>;

function secrets(scope: PinScope) {
  // Read per request: on Workers, env binds at request time.
  const pin = process.env[SECRET_NAME[scope]] ?? "";
  const base = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  // Scoped key; changing the PIN invalidates every token issued with the old one.
  return { pin, key: pin && base ? `${scope}:${base}:${pin}` : "" };
}

function clientId() {
  const h = getRequest()?.headers;
  return (
    h?.get("cf-connecting-ip") ??
    h?.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    h?.get("x-real-ip") ??
    "unknown"
  );
}

export type UnlockResult =
  | { ok: true; token: string; expiresAt: number }
  | { ok: false; reason: "wrong" | "locked" | "not_configured"; retryInMs?: number };

export async function unlockWithPin(scope: PinScope, pin: string): Promise<UnlockResult> {
  const s = secrets(scope);
  if (!s.pin || !s.key) return { ok: false, reason: "not_configured" };
  const limiter = limiters[scope];
  const who = clientId();
  const wait = limiter.blockedFor(who);
  if (wait > 0) return { ok: false, reason: "locked", retryInMs: wait };
  if (!(await safeEqual(pin, s.pin))) {
    limiter.fail(who);
    await new Promise((r) => setTimeout(r, 800));
    const next = limiter.blockedFor(who);
    return next > 0 ? { ok: false, reason: "locked", retryInMs: next } : { ok: false, reason: "wrong" };
  }
  limiter.reset(who);
  return { ok: true, ...(await signOverviewToken(s.key)) };
}

/** Throws PIN_REQUIRED unless the token is valid for this scope and not expired. */
export async function assertPinToken(scope: PinScope, token: unknown) {
  const { key } = secrets(scope);
  if (!key || !(await verifyOverviewToken(key, token))) throw new Error(PIN_REQUIRED);
}
