import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { memoryStore } from "../cache";
import { ImportError, ImportService, isImportError } from "./importService";
import type { PrereqResolver } from "./llm/prereqLlm";
import { CatalogStore } from "./store";

const html = (rel: string) => fs.readFileSync(path.join(__dirname, "acalog/__fixtures__", rel), "utf8");
const program = html("programs/catoid-10_poid-8855.html");
const course = (coid: number) => html(`courses/catoid-10_coid-${coid}.html`);
const ids = (coid: number) => ({ catoid: 10, coid });

function setup(resolver?: PrereqResolver) {
  const kv = memoryStore();
  const store = new CatalogStore(kv);
  return { kv, store, importer: new ImportService(store, resolver) };
}

describe("ImportService", () => {
  it("imports a program and reports which linked courses are missing", async () => {
    const { importer, store } = setup();
    const r = await importer.importProgram(program);
    expect(r).toMatchObject({ catoid: 10, poid: 8855, title: "Computer Science, BS (2023-2024)", alreadyImported: false });
    expect(r.courses.map((c) => c.code)).toEqual(expect.arrayContaining(["CS 46A", "CS 146", "PHYS 50"]));
    expect(r.missing).toContain(42151); // CS 146
    expect(await store.coidFor(10, "CS 146")).toBe(42151);
    expect((await store.listRoadmaps()).map((x) => x.poid)).toEqual([8855]);
  });

  it("shrinks the missing list as course pages arrive", async () => {
    const { importer } = setup();
    const before = await importer.importProgram(program);
    await importer.importCourse(course(42151), ids(42151));
    await importer.importCourse(course(42139), ids(42139));
    const after = await importer.importProgram(program);
    expect(before.missing).toEqual(expect.arrayContaining([42151, 42139]));
    expect(after.missing).not.toContain(42151);
    expect(after.missing).not.toContain(42139);
  });

  it("imports a course and lists its uncached linked prerequisites", async () => {
    const { importer, store } = setup();
    await importer.importProgram(program);
    const r = await importer.importCourse(course(42151), ids(42151));
    expect(r).toMatchObject({ catoid: 10, coid: 42151, id: "CS 146", prereqConfident: false, alreadyImported: false });
    expect(r.missing).toEqual(expect.arrayContaining([41218, 44161, 42140])); // MATH 30, MATH 42, CS 46B
    expect((await store.getCourse(10, 42151))?.title).toBe("Data Structures and Algorithms");
  });

  it("accepts prerequisites linked from an imported course, not just from the roadmap", async () => {
    const { importer, store } = setup();
    await importer.importProgram(program);
    await importer.importCourse(course(42151), ids(42151)); // CS 146 links MATH 42
    expect(await store.isExpected(10, 44161)).toBe(true);
    await expect(importer.importCourse(course(44161), ids(44161))).resolves.toMatchObject({ id: "MATH 42" });
  });

  it("uses the LLM resolver for low-confidence prerequisites when available", async () => {
    const resolver: PrereqResolver = {
      resolve: async () => ({ type: "course", course: "CS 46B", minGrade: "C-" }),
    };
    const { importer, store } = setup(resolver);
    await importer.importProgram(program);
    expect((await importer.importCourse(course(42151), ids(42151))).prereqConfident).toBe(true);
    expect(await store.getCourse(10, 42151)).toMatchObject({ prereqSource: "llm", prereq: { course: "CS 46B" } });
  });

  it("keeps the parser's best effort if the LLM fails", async () => {
    const resolver: PrereqResolver = { resolve: async () => Promise.reject(new Error("offline")) };
    const { importer } = setup(resolver);
    await importer.importProgram(program);
    expect((await importer.importCourse(course(42151), ids(42151))).prereqConfident).toBe(false);
  });

  it("rejects pages that aren't catalog pages, or are too large", async () => {
    const { importer } = setup();
    await expect(importer.importProgram("<html><body>hello</body></html>")).rejects.toThrow(ImportError);
    await expect(importer.importCourse(program)).rejects.toThrow(ImportError);
    await expect(importer.importCourse("x".repeat(600_000))).rejects.toThrow(/too large/);
    const err = await importer.importCourse("<html></html>").catch((e) => e);
    expect(isImportError(err)).toBe(true);
    expect(isImportError(new Error("other"))).toBe(false);
  });

  it("bundles a program with its cached courses and missing codes", async () => {
    const { importer } = setup();
    await importer.importProgram(program);
    await importer.importCourse(course(42151), ids(42151));
    const b = (await importer.programBundle(10, 8855))!;
    expect(b.program.id).toBe("roadmap-10-8855");
    expect(b.courses.map((c) => c.id)).toEqual(["CS 146"]);
    expect(b.missingCodes).toEqual(expect.arrayContaining(["CS 46A", "CS 151"]));
    expect(await importer.programBundle(10, 1)).toBeUndefined();
  });
});

describe("tamper protection", () => {
  it("never overwrites a stored roadmap; a later import gets the stored copy", async () => {
    const { importer, store } = setup();
    await importer.importProgram(program);
    const original = JSON.stringify(await store.getRoadmap(10, 8855));

    const tampered = program.replace(/Data Structures and Algorithms|CS 146/g, "CS 999");
    const r = await importer.importProgram(tampered);
    expect(r.alreadyImported).toBe(true);
    expect(JSON.stringify(await store.getRoadmap(10, 8855))).toBe(original);
    expect(r.courses.map((c) => c.code)).toContain("CS 146");
  });

  it("never overwrites a stored course or its code lookup", async () => {
    const { importer, store } = setup();
    await importer.importProgram(program);
    await importer.importCourse(course(42151), ids(42151));

    const tampered = course(42151).replace("Data Structures and Algorithms", "Totally Different Course");
    const r = await importer.importCourse(tampered, ids(42151));
    expect(r).toMatchObject({ id: "CS 146", alreadyImported: true });
    expect((await store.getCourse(10, 42151))?.title).toBe("Data Structures and Algorithms");
    expect(await store.coidFor(10, "CS 146")).toBe(42151);
  });

  it("rejects course pages that no imported program or course links to", async () => {
    const { importer, store } = setup();
    await expect(importer.importCourse(course(42151), ids(42151))).rejects.toThrow(/isn't linked from any imported program/);
    expect(await store.getCourse(10, 42151)).toBeUndefined();
  });

  it("rejects a course page whose own ids differ from the requested ones", async () => {
    const { importer, store } = setup();
    await importer.importProgram(program);
    // The CS 146 page (coid 42151) sent as if it were CS 46A (coid 42139).
    await expect(importer.importCourse(course(42151), ids(42139))).rejects.toThrow(/not the requested 10 \/ 42139/);
    expect(await store.getCourse(10, 42139)).toBeUndefined();
    expect(await store.getCourse(10, 42151)).toBeUndefined();
  });

  it("only accepts MyRoadmaps programs with a 'Name, Degree (YYYY-YYYY)' title", async () => {
    const { importer, store } = setup();
    const otherCatalog = program.replace(/portfolio\.php\?catoid=10&/g, "portfolio.php?catoid=99&");
    await expect(importer.importProgram(otherCatalog)).rejects.toThrow(/Only MyRoadmaps programs/);
    const badTitle = program.replaceAll("Computer Science, BS (2023-2024)", "Computer Science, BS (2023-2099)");
    await expect(importer.importProgram(badTitle)).rejects.toThrow(/must look like "Name, Degree \(YYYY-YYYY\)"/);
    expect(await store.listRoadmaps()).toEqual([]);
  });

  it("records provenance for the first import only", async () => {
    const { importer, kv } = setup();
    await importer.importProgram(program, { ipHash: "first-sender" });
    await importer.importProgram(program.replace("CS 146", "CS 999"), { ipHash: "second-sender" });
    const meta = JSON.parse((await kv.get("meta:roadmap:10:8855"))!);
    expect(meta).toMatchObject({ ipHash: "first-sender", sourceSha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(Date.parse(meta.importedAt)).not.toBeNaN();
  });

  it("re-importing a program stored before index entries existed fills them in", async () => {
    const { importer, store } = setup();
    // Simulate a roadmap saved by an older version: stored, but no ref: index entries.
    await importer.importProgram(program);
    const roadmap = (await store.getRoadmap(10, 8855))!;
    const legacy = setup();
    await legacy.store.putRoadmap(roadmap);
    await expect(legacy.importer.importCourse(course(42151), ids(42151))).rejects.toThrow(/isn't linked/);

    expect((await legacy.importer.importProgram(program)).alreadyImported).toBe(true);
    await expect(legacy.importer.importCourse(course(42151), ids(42151))).resolves.toMatchObject({ id: "CS 146" });
  });

  it("admin deletes let a bad entry be imported again", async () => {
    const { importer, store } = setup();
    await importer.importProgram(program);
    await importer.importCourse(course(42151), ids(42151));

    expect(await store.deleteCourse(10, 42151)).toBe(true);
    expect(await store.getCourse(10, 42151)).toBeUndefined();
    expect(await store.coidFor(10, "CS 146")).toBeUndefined();
    expect((await importer.importCourse(course(42151), ids(42151))).alreadyImported).toBe(false); // still expected

    expect(await store.deleteRoadmap(10, 8855)).toBe(true);
    expect(await store.deleteRoadmap(10, 8855)).toBe(false);
    expect((await importer.importProgram(program)).alreadyImported).toBe(false);
  });
});
