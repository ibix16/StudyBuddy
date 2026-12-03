import "server-only";
import { memoryStore, type KeyValueStore } from "../cache";
import { ImportService } from "../catalog/importService";
import { createClaudePrereqResolver } from "../catalog/llm/prereqLlm";
import { CatalogStore } from "../catalog/store";
import { memoryRateLimiter, type RateLimiter } from "./rateLimit";
import { supabaseRateLimiter, supabaseStore } from "./supabaseStore";

// process wide services for the route handlers. the kv store and rate limiter live on globalThis
// so they survive dev hot reloads, the services themselves get rebuilt when this module reloads
// so code changes show up without a restart.
//
// storage and rate limit counters: supabase when SUPABASE_URL and SUPABASE_SECRET_KEY are set
// (persistent and shared by every server instance), otherwise memory (local dev without a
// database, resets on restart)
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
    // the LLM prerequisite fallback is used only when an API key is configured.
    const resolver = process.env.ANTHROPIC_API_KEY ? createClaudePrereqResolver({ cache: kv }) : undefined;
    cached = { store, importer: new ImportService(store, resolver), limiter };
  }
  return cached;
}
