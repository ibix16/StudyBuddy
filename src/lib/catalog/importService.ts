import { createHash } from "node:crypto";
import { parseCoursePage } from "./acalog/parseCourse";
import { parseRoadmapPage } from "./acalog/parseRoadmap";
import { referencedCourses } from "../engine/prereq";
import { roadmapToProgram } from "./roadmapToProgram";
import type { PrereqResolver } from "./llm/prereqLlm";
import { roadmapRefs, type CatalogStore, type Provenance } from "./store";
import type { Course, CourseRef, Program, Roadmap } from "./types";

/** Upper bounds on uploaded HTML; real pages are ~350 KB (program) and ~12 KB (course). */
export const MAX_PROGRAM_HTML = 2_000_000;
export const MAX_COURSE_HTML = 500_000;

// Catalogs we import from: 10 is the MyRoadmaps catalog, which holds every year's roadmaps
export const ALLOWED_CATOIDS: ReadonlySet<number> = new Set([10]);

// Who sent a page, for provenance. Optional so tests and scripts can omit it
export interface ImportSource {
  ipHash?: string;
}

const provenanceOf = (html: string, source?: ImportSource): Provenance => ({
  importedAt: new Date().toISOString(),
  sourceSha256: createHash("sha256").update(html).digest("hex"),
  ...(source?.ipHash ? { ipHash: source.ipHash } : {}),
});

// "2023-2024": two consecutive years
const isCatalogYear = (y: string | undefined) => {
  const m = y?.match(/^(\d{4})-(\d{4})$/);
  return !!m && Number(m[2]) === Number(m[1]) + 1;
};

export class ImportError extends Error {
  override name = "ImportError";
}

/** Checks by name: dev servers can load this module twice, which breaks `instanceof`. */
export const isImportError = (e: unknown): e is ImportError => e instanceof Error && e.name === "ImportError";

export interface ProgramImportResult {
  catoid: number;
  poid: number;
  title: string;
  /** Every course the roadmap links to, so the importer knows what to fetch. */
  courses: CourseRef[];
  /** coids from `courses` that aren't cached yet. */
  missing: number[];
  /** True when the roadmap was already stored; the stored copy is kept and the submitted page ignored. */
  alreadyImported: boolean;
}

export interface CourseImportResult {
  catoid: number;
  coid: number;
  id: string;
  prereqConfident: boolean;
  /** Linked prerequisite / corequisite courses that aren't cached yet. */
  missing: number[];
  // True when the course was already stored; the stored copy is kept and the submitted page ignored
  alreadyImported: boolean;
}

export interface ProgramBundle {
  roadmap: Roadmap;
  program: Program;
  courses: Course[];
  /** Course codes the program or its prerequisites mention that aren't cached. */
  missingCodes: string[];
}

/**
 * Turns page HTML posted by the browser extension into cached catalog data.
 * The HTML comes from users' browsers, so it is size-limited and only ever
 * parsed (never rendered or executed).
 *
 * The stored data is shared by every student, so imports are guarded:
 *   - only MyRoadmaps program pages with a "Name, Degree (YYYY-YYYY)" title are accepted;
 *   - a course page is accepted only if a stored roadmap or course links to it, and the ids
 *     the page states must match the ids it was requested with;
 *   - the first import wins: stored roadmaps and courses are never overwritten, and replies
 *     are built from the stored copy, not the submitted page.
 */
export class ImportService {
  constructor(
    private store: CatalogStore,
    private resolver?: PrereqResolver,
  ) {}

  async importProgram(html: string, source?: ImportSource): Promise<ProgramImportResult> {
    if (html.length > MAX_PROGRAM_HTML) throw new ImportError("Program page is too large");
    let roadmap: Roadmap;
    try {
      roadmap = parseRoadmapPage(html);
    } catch (e) {
      throw new ImportError(`Not a recognizable program page: ${(e as Error).message}`);
    }
    if (!ALLOWED_CATOIDS.has(roadmap.catoid)) throw new ImportError(`Only MyRoadmaps programs can be imported (catoid ${roadmap.catoid})`);
    if (!roadmap.degree || !isCatalogYear(roadmap.catalogYear)) {
      throw new ImportError(`Program title must look like "Name, Degree (YYYY-YYYY)": "${roadmap.title}"`);
    }
    if (roadmap.terms.length === 0) throw new ImportError("Program page has no roadmap terms");

    const created = await this.store.putRoadmap(roadmap, provenanceOf(html, source));
    const stored = created ? roadmap : ((await this.store.getRoadmap(roadmap.catoid, roadmap.poid)) ?? roadmap);
    // Idempotent: also fills in index entries for roadmaps stored before they existed.
    await this.store.indexRefs(stored.catoid, roadmapRefs(stored));

    const courses = dedupeRefs(
      stored.terms.flatMap((t) => t.slots.flatMap((s) => [...s.options.flat(), ...s.recommended])),
    );
    const coids = courses.flatMap((c) => (c.coid ? [c.coid] : []));
    return {
      catoid: stored.catoid,
      poid: stored.poid,
      title: stored.title,
      courses,
      missing: await this.store.missing(stored.catoid, coids),
      alreadyImported: !created,
    };
  }

  /** `ids` are the catoid/coid the page was requested with; the page's own ids, if it states them, must match. */
  async importCourse(html: string, ids?: { catoid: number; coid: number }, source?: ImportSource): Promise<CourseImportResult> {
    if (html.length > MAX_COURSE_HTML) throw new ImportError("Course page is too large");
    let course: Course;
    try {
      course = parseCoursePage(html, ids);
    } catch (e) {
      throw new ImportError(`Not a recognizable course page: ${(e as Error).message}`);
    }
    const catoid = course.catoid!;
    const coid = course.coid!;
    if (ids && (ids.catoid !== catoid || ids.coid !== coid)) {
      throw new ImportError(`Course page is for catoid ${catoid} / coid ${coid}, not the requested ${ids.catoid} / ${ids.coid}`);
    }
    if (!ALLOWED_CATOIDS.has(catoid)) throw new ImportError(`Only MyRoadmaps courses can be imported (catoid ${catoid})`);

    const existing = await this.store.getCourse(catoid, coid);
    if (existing) return this.courseResult(existing, false);

    if (!(await this.store.isExpected(catoid, coid))) {
      throw new ImportError(`Course ${course.id} (coid ${coid}) isn't linked from any imported program or course; import its program first`);
    }

    if (!course.prereqConfident && course.prereqText && this.resolver) {
      try {
        const prereq = await this.resolver.resolve(course.prereqText, course.id);
        course = { ...course, prereq, prereqConfident: true, prereqSource: "llm" };
      } catch {
        // Keep the deterministic best effort; the course stays flagged for a later retry.
      }
    }
    if (course.prereqConfident && !course.prereqSource) course = { ...course, prereqSource: "parser" };

    const created = await this.store.putCourse(course, provenanceOf(html, source));
    // Another request may have stored it first; the stored copy wins.
    const stored = created ? course : ((await this.store.getCourse(catoid, coid)) ?? course);
    return this.courseResult(stored, created);
  }

  /** Indexes a stored course's links and reports which of them still need importing. */
  private async courseResult(course: Course, created: boolean): Promise<CourseImportResult> {
    const catoid = course.catoid!;
    const coid = course.coid!;
    await this.store.indexRefs(catoid, course.linkedCourses, { code: course.id, coid });
    const linked = course.linkedCourses.flatMap((r) => (r.coid ? [r.coid] : []));
    return {
      catoid,
      coid,
      id: course.id,
      prereqConfident: course.prereqConfident,
      missing: await this.store.missing(catoid, linked),
      alreadyImported: !created,
    };
  }

  /** Everything the app needs for one program: roadmap, requirements, and cached courses. */
  async programBundle(catoid: number, poid: number): Promise<ProgramBundle | undefined> {
    const roadmap = await this.store.getRoadmap(catoid, poid);
    if (!roadmap) return undefined;
    const program = roadmapToProgram(roadmap);

    // Walk program courses and, transitively, their prerequisites.
    const queue = program.groups.flatMap((g) =>
      g.kind === "oneOf" ? g.options.flat() : "courses" in g ? g.courses : [],
    );
    const seen = new Set<string>();
    const courses: Course[] = [];
    const missingCodes: string[] = [];
    while (queue.length) {
      const code = queue.shift()!;
      if (seen.has(code)) continue;
      seen.add(code);
      const course = await this.store.getCourseByCode(catoid, code);
      if (!course) {
        missingCodes.push(code);
        continue;
      }
      courses.push(course);
      queue.push(...referencedCourses(course.prereq));
    }
    return { roadmap, program, courses, missingCodes };
  }
}

function dedupeRefs(refs: CourseRef[]): CourseRef[] {
  const m = new Map<string, CourseRef>();
  for (const r of refs) if (!m.has(r.code) || (!m.get(r.code)!.coid && r.coid)) m.set(r.code, r);
  return [...m.values()];
}
