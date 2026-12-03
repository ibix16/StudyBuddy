import "server-only";
import { clientIpHash } from "./http";

/**
 * Per-IP rate limiting with fixed time windows.
 *
 * On Vercel every request may run on a different server instance, so counters must live in
 * shared storage: in production the Supabase limiter (supabaseStore.ts, SQL function
 * `rate_limit_hit`) counts atomically in Postgres
 * Locally, without Supabase, counts are kept in memory
 * Clients are identified by a keyed hash of their IP (http.ts); set IP_HASH_SECRET
 * in production so every instance computes the same hash.
 */
export interface RateLimitResult {
  allowed: boolean;
  // Requests counted in the current window, including this one
  count: number;
  // Seconds until the current window ends
  retryAfter: number;
}

export interface RateLimiter {
  // Counts one request against `bucket` in the current `windowSeconds` window
  hit(bucket: string, windowSeconds: number, limit: number): Promise<RateLimitResult>;
}

export interface Limit {
  windowSeconds: number;
  limit: number;
}

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Limits per endpoint group, per client IP. Sized for real use:
 *   importProgram - a student imports one or two programs; the team pre-seeds a few dozen
 *   importCourse  - the extension sends about 20/min and at most 200 per run
 *   catalogRead   - onboarding polls the program list every 4 s (15/min per open tab)
 *   admin         - occasional manual fixes
 */
export const RATE_LIMITS = {
  importProgram: [
    { windowSeconds: HOUR, limit: 30 },
    { windowSeconds: DAY, limit: 100 },
  ],
  importCourse: [
    { windowSeconds: MINUTE, limit: 40 },
    { windowSeconds: DAY, limit: 1000 },
  ],
  catalogRead: [{ windowSeconds: MINUTE, limit: 60 }],
  admin: [{ windowSeconds: MINUTE, limit: 20 }],
} satisfies Record<string, Limit[]>;

export type RateLimitName = keyof typeof RATE_LIMITS;

// Fixed-window counters in this server's memory (local dev and tests)
export function memoryRateLimiter(now: () => number = Date.now): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();
  return {
    async hit(bucket, windowSeconds, limit) {
      const t = now();
      const size = windowSeconds * 1000;
      const start = Math.floor(t / size) * size;
      const key = `${bucket}:${windowSeconds}`;
      const w = windows.get(key);
      const count = w && w.start === start ? w.count + 1 : 1;
      windows.set(key, { start, count });
      if (windows.size > 10_000) for (const [k, v] of windows) if (v.start < start - DAY * 1000) windows.delete(k);
      return { allowed: count <= limit, count, retryAfter: Math.ceil((start + size - t) / 1000) };
    },
  };
}

/**
 * Applies the named limits to this request. Returns a 429 response when a limit is exceeded,
 * or undefined to continue. If the limiter itself fails (e.g. the database is unreachable),
 * the request is allowed and the error logged, so an outage of the limiter doesn't take
 * the app down with it.
 */
export async function enforceRateLimit(request: Request, name: RateLimitName, limiter: RateLimiter): Promise<Response | undefined> {
  const who = clientIpHash(request);
  for (const { windowSeconds, limit } of RATE_LIMITS[name]) {
    let result: RateLimitResult;
    try {
      result = await limiter.hit(`${name}:${who}`, windowSeconds, limit);
    } catch (e) {
      console.error(`[rate-limit] ${name}: limiter unavailable, allowing request:`, (e as Error).message);
      return undefined;
    }
    if (!result.allowed) {
      const wait = Math.max(1, result.retryAfter);
      return Response.json(
        { error: `Too many requests. Try again in ${formatWait(wait)}.`, retryAfter: wait },
        { status: 429, headers: { "Retry-After": String(wait) } },
      );
    }
  }
  return undefined;
}

function formatWait(seconds: number): string {
  if (seconds < 90) return `${seconds} seconds`;
  if (seconds < 90 * 60) return `${Math.ceil(seconds / 60)} minutes`;
  return `${Math.ceil(seconds / 3600)} hours`;
}
