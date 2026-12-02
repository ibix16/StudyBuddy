import "server-only";
import { memoryStore, type KeyValueStore } from "../cache";
import { ImportService } from "../catalog/importService";
import { createClaudePrereqResolver } from "../catalog/llm/prereqLlm";
import { CatalogStore } from "../catalog/store";
import { supabaseStore } from "./supabaseStore";

/**
 * Process-wide services for route handlers. The key-value store lives on
 * globalThis, so it survives dev hot reloads; the services themselves are
 * rebuilt when this module reloads, so code changes take effect without
 * restarting.
 *
 * Storage: Supabase when SUPABASE_URL and SUPABASE_SECRET_KEY are set (data
 * persists across restarts and deployments), otherwise an in-memory Map
 * (local dev without a database; data resets on restart).
 */
function createStore(): KeyValueStore {
  const { SUPABASE_URL: url, SUPABASE_SECRET_KEY: key } = process.env;
  return url && key ? supabaseStore(url, key) : memoryStore();
}

const g = globalThis as unknown as { __kv?: KeyValueStore };

interface Services {
  store: CatalogStore;
  importer: ImportService;
}

let cached: Services | undefined;

export function services(): Services {
  if (!cached) {
    const kv = (g.__kv ??= createStore());
    const store = new CatalogStore(kv);
    // The LLM prerequisite fallback is used only when an API key is configured.
    const resolver = process.env.ANTHROPIC_API_KEY ? createClaudePrereqResolver({ cache: kv }) : undefined;
    cached = { store, importer: new ImportService(store, resolver) };
  }
  return cached;
}
