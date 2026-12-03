// tiny async key-value store. two implementations share this interface:
//   memoryStore()   - a Map in server memory (local dev and tests, lost on restart)
//   supabaseStore() - the `kv` table in supabase (src/lib/server/supabaseStore.ts)
// services.ts picks supabase when its env vars are set
export interface KeyValueStore {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  // only writes if `key` isn't there yet (atomic), returns whether it wrote
  setIfAbsent(key: string, value: string): Promise<boolean>;
  // setIfAbsent for a bunch of keys in one round trip, existing keys stay as they are
  setManyIfAbsent(entries: [string, string][]): Promise<void>;
  delete(key: string): Promise<void>;
  // all the keys that start with `prefix`
  keys(prefix: string): Promise<string[]>;
  // [key, value] pairs for keys that start with `prefix`, one round trip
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
