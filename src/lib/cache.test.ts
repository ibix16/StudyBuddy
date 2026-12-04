import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { memoryStore, type KeyValueStore } from "./cache";
import { supabaseStore } from "./server/supabaseStore";

/**
 * The same contract for every KeyValueStore. The Supabase run is optional and touches
 * the real `kv` table:
 *   SUPABASE_TEST=1 npx vitest run src/lib/cache.test.ts
 */
function contract(name: string, make: () => KeyValueStore) {
  describe(name, () => {
    const store = make();
    // "_" and "%" are LIKE wildcards: the prefix scan must treat them literally.
    const p = `__test__:${randomUUID()}:`;
    const written: string[] = [];
    const put = async (k: string, v: string) => {
      written.push(k);
      await store.set(k, v);
    };

    afterAll(async () => {
      for (const k of written) await store.delete(k);
    });

    it("gets what it sets, overwrites, and returns undefined for missing keys", async () => {
      expect(await store.get(`${p}missing`)).toBeUndefined();
      await put(`${p}a`, "1");
      expect(await store.get(`${p}a`)).toBe("1");
      await put(`${p}a`, "2");
      expect(await store.get(`${p}a`)).toBe("2");
    });

    it("lists keys and entries by prefix only, treating % and _ literally", async () => {
      await put(`${p}roadmap:1`, '{"n":1}');
      await put(`${p}roadmap:2`, '{"n":2}');
      await put(`${p}course:1`, "c");
      await put(`${p}x%y`, "literal percent");
      await put(`${p}xzy`, "would match x%y as a wildcard");
      await put(`${p}u_v`, "literal underscore");
      await put(`${p}uzv`, "would match u_v as a wildcard");

      expect((await store.keys(`${p}roadmap:`)).sort()).toEqual([`${p}roadmap:1`, `${p}roadmap:2`]);
      expect((await store.entries(`${p}roadmap:`)).sort()).toEqual([
        [`${p}roadmap:1`, '{"n":1}'],
        [`${p}roadmap:2`, '{"n":2}'],
      ]);
      expect(await store.keys(`${p}x%`)).toEqual([`${p}x%y`]);
      expect(await store.keys(`${p}u_`)).toEqual([`${p}u_v`]);
    });

    it("setIfAbsent writes only new keys and reports whether it wrote", async () => {
      written.push(`${p}once`);
      expect(await store.setIfAbsent(`${p}once`, "first")).toBe(true);
      expect(await store.setIfAbsent(`${p}once`, "second")).toBe(false);
      expect(await store.get(`${p}once`)).toBe("first");
    });

    it("setIfAbsent lets exactly one of several simultaneous writers win", async () => {
      written.push(`${p}race`);
      const wins = await Promise.all(["a", "b", "c", "d", "e"].map((v) => store.setIfAbsent(`${p}race`, v)));
      expect(wins.filter(Boolean)).toHaveLength(1);
      expect(["a", "b", "c", "d", "e"]).toContain(await store.get(`${p}race`));
    });

    it("setManyIfAbsent inserts new keys, keeps existing ones, and tolerates duplicates", async () => {
      await put(`${p}m:old`, "kept");
      written.push(`${p}m:new1`, `${p}m:new2`);
      await store.setManyIfAbsent([
        [`${p}m:old`, "overwritten?"],
        [`${p}m:new1`, "one"],
        [`${p}m:new1`, "duplicate in same batch"],
        [`${p}m:new2`, "two"],
      ]);
      expect(await store.get(`${p}m:old`)).toBe("kept");
      expect(await store.get(`${p}m:new1`)).toBe("one");
      expect(await store.get(`${p}m:new2`)).toBe("two");
      await store.setManyIfAbsent([]); // no-op
    });

    it("deletes keys", async () => {
      await put(`${p}gone`, "x");
      await store.delete(`${p}gone`);
      expect(await store.get(`${p}gone`)).toBeUndefined();
      await store.delete(`${p}never-existed`); // no error
    });
  });
}

contract("memoryStore", memoryStore);

if (process.env.SUPABASE_TEST) {
  process.loadEnvFile(".env.local");
  const { SUPABASE_URL: url, SUPABASE_SECRET_KEY: key } = process.env;
  if (!url || !key) throw new Error("SUPABASE_TEST is set but SUPABASE_URL / SUPABASE_SECRET_KEY are missing from .env.local");
  contract("supabaseStore", () => supabaseStore(url, key));
}
