import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { enforceRateLimit, memoryRateLimiter, RATE_LIMITS, type RateLimiter } from "./rateLimit";
import { supabaseRateLimiter } from "./supabaseStore";

const req = (ip: string) => new Request("http://localhost/api/import/program", { method: "POST", headers: { "x-forwarded-for": ip } });

describe("memoryRateLimiter", () => {
  it("counts within a window, blocks over the limit, and resets in the next window", async () => {
    let now = Date.UTC(2026, 11, 2, 12, 0, 10); // 10 s into a minute
    const limiter = memoryRateLimiter(() => now);
    const hits = [];
    for (let i = 0; i < 4; i++) hits.push(await limiter.hit("b", 60, 3));
    expect(hits.map((h) => h.allowed)).toEqual([true, true, true, false]);
    expect(hits[3]).toMatchObject({ count: 4, retryAfter: 50 });

    now += 50_000; // next minute
    expect(await limiter.hit("b", 60, 3)).toMatchObject({ allowed: true, count: 1 });
  });

  it("keeps buckets and window sizes separate", async () => {
    const limiter = memoryRateLimiter(() => 0);
    await limiter.hit("a", 60, 1);
    expect((await limiter.hit("a", 60, 1)).allowed).toBe(false);
    expect((await limiter.hit("b", 60, 1)).allowed).toBe(true);
    expect((await limiter.hit("a", 3600, 1)).allowed).toBe(true);
  });
});

describe("enforceRateLimit", () => {
  it("returns 429 with Retry-After once a client exceeds a limit, per client IP", async () => {
    const limiter = memoryRateLimiter(() => 0);
    const { limit } = RATE_LIMITS.importProgram[0];
    for (let i = 0; i < limit; i++) expect(await enforceRateLimit(req("1.1.1.1"), "importProgram", limiter)).toBeUndefined();

    const blocked = (await enforceRateLimit(req("1.1.1.1"), "importProgram", limiter))!;
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await blocked.json()).error).toMatch(/Too many requests/);

    expect(await enforceRateLimit(req("2.2.2.2"), "importProgram", limiter)).toBeUndefined(); // another client
  });

  it("enforces the longer window too (daily caps)", async () => {
    let now = 0;
    const limiter = memoryRateLimiter(() => now);
    const [perMinute, perDay] = RATE_LIMITS.importCourse;
    let blockedAt = -1;
    for (let i = 0; i < perDay.limit + 1 && blockedAt < 0; i++) {
      if (i > 0 && i % perMinute.limit === 0) now += 60_000; // stay under the per-minute limit
      const r = await enforceRateLimit(req("3.3.3.3"), "importCourse", limiter);
      if (r) blockedAt = i;
    }
    expect(blockedAt).toBe(perDay.limit);
  });

  it("allows the request (and logs) if the limiter itself fails", async () => {
    const broken: RateLimiter = { hit: async () => Promise.reject(new Error("db down")) };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await enforceRateLimit(req("4.4.4.4"), "catalogRead", broken)).toBeUndefined();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("limiter unavailable"), "db down");
    log.mockRestore();
  });
});

/**
 * Opt-in, against the real Supabase function (run the rate-limit SQL first):
 *   SUPABASE_TEST=1 npx vitest run src/lib/server/rateLimit.test.ts
 * Uses a random bucket, so it doesn't affect real clients.
 */
if (process.env.SUPABASE_TEST) {
  process.loadEnvFile(".env.local");
  const { SUPABASE_URL: url, SUPABASE_SECRET_KEY: key } = process.env;
  describe("supabaseRateLimiter", () => {
    it("counts atomically across concurrent requests and blocks over the limit", async () => {
      const limiter = supabaseRateLimiter(url!, key!);
      const bucket = `__test__:${randomUUID()}`;
      const results = await Promise.all(Array.from({ length: 8 }, () => limiter.hit(bucket, 3600, 5)));
      expect(results.map((r) => r.count).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      expect(results.filter((r) => r.allowed)).toHaveLength(5);
      expect(results.every((r) => r.retryAfter > 0 && r.retryAfter <= 3600)).toBe(true);
    });
  });
}
