/**
 * Minimal async key-value store. Two implementations share this interface:
 *   memoryStore()   - a Map in server memory (local dev and tests; lost on restart)
 *   supabaseStore() - the `kv` table in Supabase (src/lib/server/supabaseStore.ts)
 * services.ts picks Supabase when its env vars are set.
 */
export interface KeyValueStore {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  /** Writes only if `key` doesn't exist yet (atomically); returns whether it was written. */
  setIfAbsent(key: string, value: string): Promise<boolean>;
  /** setIfAbsent for many keys in one round trip; existing keys are left unchanged. */
  setManyIfAbsent(entries: [string, string][]): Promise<void>;
  delete(key: string): Promise<void>;
  /** Keys starting with `prefix`. */
  keys(prefix: string): Promise<string[]>;
  /** [key, value] pairs for keys starting with `prefix`, in one round trip. */
  entries(prefix: string): Promise<[string, string][]>;
}

export function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    async get(key) {
      return map.get(key);
    },
    async set(key, value) {
      map.set(key, value);
    },
    async setIfAbsent(key, value) {
      if (map.has(key)) return false;
      map.set(key, value);
      return true;
    },
    async setManyIfAbsent(entries) {
      for (const [k, v] of entries) if (!map.has(k)) map.set(k, v);
    },
    async delete(key) {
      map.delete(key);
    },
    async keys(prefix) {
      return [...map.keys()].filter((k) => k.startsWith(prefix));
    },
    async entries(prefix) {
      return [...map.entries()].filter(([k]) => k.startsWith(prefix));
    },
  };
}
