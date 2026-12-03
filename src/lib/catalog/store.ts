import type { KeyValueStore } from "../cache";
import { CourseSchema, RoadmapSchema, type Course, type CourseId, type CourseRef, type Roadmap } from "./types";

/**
 * Shared catalog cache, keyed the way Acalog identifies things:
 *
 *   roadmap:<catoid>:<poid>        Roadmap
 *   course:<catoid>:<coid>         Course
 *   code:<catoid>:<CODE>           coid, so plain-text course codes (no link) can be resolved
 *   ref:<catoid>:<coid>            course code as linked; marks a coid that a saved roadmap or course links to
 *   meta:<roadmap|course key>      Provenance of the first import (when, page hash, hashed sender IP)
 *
 * Course data differs by catalog, so everything is scoped by catoid.
 *
 * Tamper protection: the data is shared by every student, so the first import wins.
 * Roadmaps, courses and code/ref index entries are only ever inserted, never overwritten
 * by a later import; fixing a bad entry means deleting it (admin) and importing again.
 */
export interface Provenance {
  importedAt: string;
  /** SHA-256 of the page HTML that produced the entry. */
  sourceSha256: string;
  /** Salted hash of the sender's IP, so a bad import can be traced without storing IPs. */
  ipHash?: string;
}

const roadmapKey = (catoid: number, poid: number) => `roadmap:${catoid}:${poid}`;
const courseKey = (catoid: number, coid: number) => `course:${catoid}:${coid}`;
const codeKey = (catoid: number, code: string) => `code:${catoid}:${code.toUpperCase()}`;
const refKey = (catoid: number, coid: number) => `ref:${catoid}:${coid}`;

/** Every course a roadmap links to (slot options, recommendations, notes). */
export function roadmapRefs(r: Roadmap): CourseRef[] {
  return [...r.terms.flatMap((t) => t.slots.flatMap((s) => [...s.options.flat(), ...s.recommended])), ...r.notesCourses];
}

export class CatalogStore {
  constructor(private kv: KeyValueStore) {}

  /** Saves a roadmap unless one is already stored for its catoid/poid; returns whether it was saved. */
  async putRoadmap(r: Roadmap, provenance?: Provenance): Promise<boolean> {
    const key = roadmapKey(r.catoid, r.poid);
    const created = await this.kv.setIfAbsent(key, JSON.stringify(r));
    if (created && provenance) await this.kv.set(`meta:${key}`, JSON.stringify(provenance));
    return created;
  }

  async getRoadmap(catoid: number, poid: number): Promise<Roadmap | undefined> {
    const raw = await this.kv.get(roadmapKey(catoid, poid));
    return raw ? RoadmapSchema.parse(JSON.parse(raw)) : undefined;
  }

  async listRoadmaps(): Promise<Roadmap[]> {
    // One query for every roadmap (not one per program): the landing page and onboarding's polling call this.
    const rows = await this.kv.entries("roadmap:");
    return rows.map(([, raw]) => RoadmapSchema.parse(JSON.parse(raw))).sort((a, b) => a.title.localeCompare(b.title));
  }

  /** Saves a course unless one is already stored for its catoid/coid; returns whether it was saved. */
  async putCourse(c: Course, provenance?: Provenance): Promise<boolean> {
    if (c.catoid === undefined || c.coid === undefined) throw new Error(`Course ${c.id} has no catalog ids`);
    const key = courseKey(c.catoid, c.coid);
    const created = await this.kv.setIfAbsent(key, JSON.stringify(c));
    if (created && provenance) await this.kv.set(`meta:${key}`, JSON.stringify(provenance));
    return created;
  }

  async getCourse(catoid: number, coid: number): Promise<Course | undefined> {
    const raw = await this.kv.get(courseKey(catoid, coid));
    return raw ? CourseSchema.parse(JSON.parse(raw)) : undefined;
  }

  /**
   * Records the code → coid lookups and "expected course" marks for courses that a stored
   * roadmap or course links to 
   * Insert-only (first mapping wins), one round trip
   * `own` is the stored course itself, so its code resolves to its coid
   */
  async indexRefs(catoid: number, refs: CourseRef[], own?: { code: string; coid: number }): Promise<void> {
    const entries: [string, string][] = [];
    if (own) entries.push([codeKey(catoid, own.code), String(own.coid)]);
    for (const ref of refs) {
      if (!ref.coid) continue;
      entries.push([codeKey(catoid, ref.code), String(ref.coid)], [refKey(catoid, ref.coid), ref.code]);
    }
    await this.kv.setManyIfAbsent(entries);
  }

  /** Whether some stored roadmap or course links to this course (so its page is expected). */
  async isExpected(catoid: number, coid: number): Promise<boolean> {
    return (await this.kv.get(refKey(catoid, coid))) !== undefined;
  }

  async coidFor(catoid: number, code: CourseId): Promise<number | undefined> {
    const raw = await this.kv.get(codeKey(catoid, code));
    return raw ? Number(raw) : undefined;
  }

  async getCourseByCode(catoid: number, code: CourseId): Promise<Course | undefined> {
    const coid = await this.coidFor(catoid, code);
    return coid === undefined ? undefined : this.getCourse(catoid, coid);
  }

  /** The coids from `coids` that aren't cached yet (one key listing, not one lookup per course). */
  async missing(catoid: number, coids: number[]): Promise<number[]> {
    const wanted = [...new Set(coids)];
    if (!wanted.length) return [];
    const have = new Set(await this.kv.keys(`course:${catoid}:`));
    return wanted.filter((coid) => !have.has(courseKey(catoid, coid)));
  }

  /** Admin: removes a roadmap so it can be imported again. Index entries stay (they only mark linked courses). */
  async deleteRoadmap(catoid: number, poid: number): Promise<boolean> {
    const key = roadmapKey(catoid, poid);
    const existed = (await this.kv.get(key)) !== undefined;
    await this.kv.delete(key);
    await this.kv.delete(`meta:${key}`);
    return existed;
  }

  /** Admin: removes a course (and its code lookup, if it points here) so it can be imported again. */
  async deleteCourse(catoid: number, coid: number): Promise<boolean> {
    const course = await this.getCourse(catoid, coid);
    const key = courseKey(catoid, coid);
    await this.kv.delete(key);
    await this.kv.delete(`meta:${key}`);
    if (course && (await this.coidFor(catoid, course.id)) === coid) await this.kv.delete(codeKey(catoid, course.id));
    return course !== undefined;
  }
}
