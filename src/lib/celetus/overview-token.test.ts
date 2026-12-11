/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { createAttemptLimiter, safeEqual, signOverviewToken, verifyOverviewToken } from "./overview-token";

describe("overview token", () => {
  test("valid until it expires", async () => {
    const { token } = await signOverviewToken("k1", 1_000, 60_000);
    expect(await verifyOverviewToken("k1", token, 30_000)).toBe(true);
    expect(await verifyOverviewToken("k1", token, 61_001)).toBe(false);
  });
  test("rejects another key, tampering and junk", async () => {
    const { token } = await signOverviewToken("k1", Date.now());
    expect(await verifyOverviewToken("k2", token)).toBe(false);
    const [p, s] = token.split(".");
    expect(await verifyOverviewToken("k1", `${p}x.${s}`)).toBe(false);
    expect(await verifyOverviewToken("k1", "abc")).toBe(false);
    expect(await verifyOverviewToken("k1", null)).toBe(false);
  });
  test("safeEqual", async () => {
    expect(await safeEqual("abc", "abc")).toBe(true);
    expect(await safeEqual("abc", "abd")).toBe(false);
  });
  test("limiter locks a client after too many failures, then frees", () => {
    const l = createAttemptLimiter({ perClient: 3, global: 10, windowMs: 1000 });
    for (let i = 0; i < 3; i++) l.fail("a", 100);
    expect(l.blockedFor("a", 200)).toBeGreaterThan(0);
    expect(l.blockedFor("b", 200)).toBe(0);
    expect(l.blockedFor("a", 1200)).toBe(0);
  });
  test("global limit blocks everyone", () => {
    const l = createAttemptLimiter({ perClient: 100, global: 2, windowMs: 1000 });
    l.fail("a", 0);
    l.fail("b", 0);
    expect(l.blockedFor("c", 10)).toBeGreaterThan(0);
  });
});
