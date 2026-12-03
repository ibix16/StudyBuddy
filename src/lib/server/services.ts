import "server-only";
import { memoryStore, type KeyValueStore } from "../cache";
import { ImportService } from "../catalog/importService";
import { createClaudePrereqResolver } from "../catalog/llm/prereqLlm";
import { CatalogStore } from "../catalog/store";
import { memoryRateLimiter, type RateLimiter } from "./rateLimit";
import { supabaseRateLimiter, supabaseStore } from "./supabaseStore";

/**
 * Process-wide services for route handlers. The key-value store and rate limiter live on
 * globalThis, so they survive dev hot reloads; the services themselves are rebuilt when
 * this module reloads, so code changes take effect without restarting.
 *
 * Storage and rate-limit counters: Supabase when SUPABASE_URL and SUPABASE_SECRET_KEY are
 * set (persistent and shared by every server instance), otherwise in memory (local dev
 * without a database; reset on restart).
 */
function supabaseEnv(): { url: string; key: string } | undefined {
  const { SUPABASE_URL: url, SUPABASE_SECRET_KEY: key } = process.env;
  return url && key ? { url, key } : undefined;
}

const g = globalThis as unknown as { __kv?: KeyValueStore; __limiter?: RateLimiter };

interface Services {
  store: CatalogStore;
  importer: ImportService;
  limiter: RateLimiter;
}

let cached: Services | undefined;

export function services(): Services {
  if (!cached) {
    const db = supabaseEnv();
    const kv = (g.__kv ??= db ? supabaseStore(db.url, db.key) : memoryStore());
    const limiter = (g.__limiter ??= db ? supabaseRateLimiter(db.url, db.key) : memoryRateLimiter());
    if (db && !process.env.IP_HASH_SECRET && process.env.NODE_ENV === "production") {
      console.warn("[rate-limit] IP_HASH_SECRET is not set: each server instance hashes IPs differently, so limits are per instance.");
    }
    const store = new CatalogStore(kv);
    // The LLM prerequisite fallback is used only when an API key is configured.
    const resolver = process.env.ANTHROPIC_API_KEY ? createClaudePrereqResolver({ cache: kv }) : undefined;
    cached = { store, importer: new ImportService(store, resolver), limiter };
  }
  return cached;
}
