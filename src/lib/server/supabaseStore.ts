import "server-only";
import { PostgrestClient } from "@supabase/postgrest-js";
import type { KeyValueStore } from "../cache";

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
  // Accept either the project URL (https://<ref>.supabase.co) or the Data API URL (…/rest/v1/).
  const db = new PostgrestClient(`${new URL(url).origin}/rest/v1`, {
    headers: { apikey: secretKey, Authorization: `Bearer ${secretKey}` },
  });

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
