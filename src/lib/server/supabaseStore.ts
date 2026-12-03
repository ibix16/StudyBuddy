import "server-only";
import { PostgrestClient } from "@supabase/postgrest-js";
import type { KeyValueStore } from "../cache";
import type { RateLimiter } from "./rateLimit";

// Server-side client for Supabase's database API, authenticated with the secret key
function supabaseClient(url: string, secretKey: string) {
  // Accept either the project URL (https://<ref>.supabase.co) or the Data API URL (…/rest/v1/)
  return new PostgrestClient(`${new URL(url).origin}/rest/v1`, {
    headers: { apikey: secretKey, Authorization: `Bearer ${secretKey}` },
  });
}

/**
 * RateLimiter backed by the SQL function `public.rate_limit_hit` (table `public.rate_limits`),
 * which increments the counter for (bucket, current window) in one atomic statement, so
 * concurrent requests on different server instances are all counted
 */
export function supabaseRateLimiter(url: string, secretKey: string): RateLimiter {
  const db = supabaseClient(url, secretKey);
  return {
    async hit(bucket, windowSeconds, limit) {
      const { data, error } = await db.rpc("rate_limit_hit", {
        p_bucket: bucket,
        p_window_seconds: windowSeconds,
        p_limit: limit,
      });
      if (error) throw new Error(`Supabase rate_limit_hit failed: ${error.message}`);
      const row = (data as { allowed: boolean; current_count: number; retry_after: number }[] | null)?.[0];
      if (!row) throw new Error("Supabase rate_limit_hit returned no row");
      return { allowed: row.allowed, count: row.current_count, retryAfter: row.retry_after };
    },
  };
}

/**
 * KeyValueStore backed by the Supabase table `public.kv` (key text primary key,
 * value text, updated_at timestamptz). The table has row level security on with
 * no policies, so only this server, using the secret key, can read or write it.
 * Never import this from client code: the secret key must stay on the server.
 *
 * Uses @supabase/postgrest-js (the database query client inside supabase-js) rather
 * than the full supabase-js SDK: we only need table queries, and supabase-js also
 * creates a realtime WebSocket client that requires Node 22+. The headers below are
 * the ones supabase-js sends when no user is signed in.
 */
const TABLE = "kv";
/** PostgREST returns at most 1000 rows per request by default; read in pages. */
const PAGE = 1000;

export function supabaseStore(url: string, secretKey: string): KeyValueStore {
  const db = supabaseClient(url, secretKey);

  const fail = (op: string, message: string): never => {
    throw new Error(`Supabase ${op} failed: ${message}`);
  };

  /** Every row whose key starts with `prefix`, selecting `columns`, ordered by key. */
  async function scan<T>(prefix: string, columns: string): Promise<T[]> {
    const pattern = prefix.replace(/[\\%_]/g, (c) => `\\${c}`) + "%";
    const rows: T[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db
        .from(TABLE)
        .select(columns)
        .like("key", pattern)
        .order("key")
        .range(from, from + PAGE - 1);
      if (error) fail("scan", error.message);
      rows.push(...((data ?? []) as T[]));
      if (!data || data.length < PAGE) return rows;
    }
  }

  return {
    async get(key) {
      const { data, error } = await db.from(TABLE).select("value").eq("key", key).maybeSingle();
      if (error) fail("get", error.message);
      return data?.value ?? undefined;
    },
    async set(key, value) {
      const { error } = await db
        .from(TABLE)
        .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: "key" });
      if (error) fail("set", error.message);
    },
    async setIfAbsent(key, value) {
      // INSERT … ON CONFLICT (key) DO NOTHING; the returned rows are only the ones actually inserted.
      const { data, error } = await db
        .from(TABLE)
        .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: "key", ignoreDuplicates: true })
        .select("key");
      if (error) fail("setIfAbsent", error.message);
      return (data?.length ?? 0) > 0;
    },
    async setManyIfAbsent(entries) {
      if (!entries.length) return;
      const now = new Date().toISOString();
      // Duplicate keys in one INSERT … ON CONFLICT statement are an error in Postgres; keep the first.
      const first = new Map<string, string>();
      for (const [k, v] of entries) if (!first.has(k)) first.set(k, v);
      const rows = [...first].map(([key, value]) => ({ key, value, updated_at: now }));
      const { error } = await db.from(TABLE).upsert(rows, { onConflict: "key", ignoreDuplicates: true });
      if (error) fail("setManyIfAbsent", error.message);
    },
    async delete(key) {
      const { error } = await db.from(TABLE).delete().eq("key", key);
      if (error) fail("delete", error.message);
    },
    async keys(prefix) {
      return (await scan<{ key: string }>(prefix, "key")).map((r) => r.key);
    },
    async entries(prefix) {
      return (await scan<{ key: string; value: string }>(prefix, "key, value")).map((r) => [r.key, r.value]);
    },
  };
}
