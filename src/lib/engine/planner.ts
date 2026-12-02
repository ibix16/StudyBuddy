import type { Catalog, CourseId, Preferences, Program, RequirementGroup } from "../catalog/types";
import { evaluatePrereq, referencedCourses, type Taken, type TakenLookup } from "./prereq";
import { SLOT_PREFIX } from "./status";

export type Season = "Fall" | "Spring";

export interface Term {
  season: Season;
  year: number;
}

export interface PlannedTerm {
  term: Term;
  courses: CourseId[];
  units: number;
}

export interface Plan {
  terms: PlannedTerm[];
  /** Courses that could not be placed, with the reason. */
  unscheduled: { courseId: CourseId; reason: string }[];
}

export function nextTerm(t: Term): Term {
  return t.season === "Fall" ? { season: "Spring", year: t.year + 1 } : { season: "Fall", year: t.year };
}

/**
 * Length of the longest chain of `toPlan` courses that depend on each course.
 * Courses that unlock long chains get scheduled first.
 */
export function criticalPathLengths(toPlan: CourseId[], catalog: Catalog): Map<CourseId, number> {
  const set = new Set(toPlan);
  const dependents = new Map<CourseId, CourseId[]>();
  for (const id of toPlan) {
    for (const pre of referencedCourses(catalog.get(id)?.prereq ?? null)) {
      if (set.has(pre)) dependents.set(pre, [...(dependents.get(pre) ?? []), id]);
    }
  }
  const memo = new Map<CourseId, number>();
  const depth = (id: CourseId, path: Set<CourseId>): number => {
    if (memo.has(id)) return memo.get(id)!;
    if (path.has(id)) return 0; // cycle guard; graph validation reports cycles separately
    path.add(id);
    const d = 1 + Math.max(0, ...(dependents.get(id) ?? []).map((c) => depth(c, path)));
    path.delete(id);
    memo.set(id, d);
    return d;
  };
  for (const id of toPlan) depth(id, new Set());
  return memo;
}

/** Lower bound on semesters remaining: the longer of the prereq chain and the unit load. */
export function estimateSemesters(toPlan: CourseId[], catalog: Catalog, maxUnits: number) {
  const chain = Math.max(0, ...criticalPathLengths(toPlan, catalog).values());
  const units = toPlan.reduce((sum, id) => sum + (catalog.get(id)?.units ?? 3), 0);
  const byUnits = Math.ceil(units / maxUnits);
  return { semesters: Math.max(chain, byUnits), chain, byUnits, units };
}

/**
 * Greedy list scheduler. Each term takes eligible courses (prereqs met by
 * earlier terms, offered that season) in priority order until the unit cap.
 * Priority: student priorities, then critical-path length, then the roadmap's
 * suggested term (when `order` is given), then major before GE (when `isMajor`
 * is given), then course id for stable output.
 */
export function planSemesters(
  toPlan: CourseId[],
  catalog: Catalog,
  taken: Map<CourseId, Taken>,
  prefs: Pick<Preferences, "maxUnits" | "priorities" | "majorFirst">,
  start: Term,
  opts: { isMajor?: (id: CourseId) => boolean; order?: Map<CourseId, number>; maxTerms?: number } = {},
): Plan {
  const cp = criticalPathLengths(toPlan, catalog);
  const prio = new Map(prefs.priorities.map((id, i) => [id, i]));
  const score = (id: CourseId) => [
    prio.has(id) ? -1000 + prio.get(id)! : 0,
    -(cp.get(id) ?? 0),
    opts.order?.get(id) ?? Number.MAX_SAFE_INTEGER,
    prefs.majorFirst && opts.isMajor ? (opts.isMajor(id) ? 0 : 1) : 0,
  ];
  const cmp = (a: CourseId, b: CourseId) => {
    const sa = score(a), sb = score(b);
    for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return sa[i] - sb[i];
    return a.localeCompare(b);
  };

  const done = new Map(taken);
  const pending = new Set(toPlan.filter((id) => !done.has(id)));
  const unscheduled: Plan["unscheduled"] = [];

  // Unverified prerequisites (prereqConfident=false) only order courses within the plan:
  // prerequisites outside it are assumed met rather than making a course unschedulable.
  const unverified = (id: CourseId) => catalog.get(id)?.prereqConfident === false;
  const lenient = (base: Map<CourseId, Taken>): TakenLookup => ({
    get: (c) => base.get(c) ?? (pending.has(c) ? undefined : {}),
  });
  const met = (id: CourseId, base: Map<CourseId, Taken>) =>
    evaluatePrereq(catalog.get(id)?.prereq ?? null, unverified(id) ? lenient(base) : base).met;

  // Courses whose prereqs can never be met from completed + planned courses.
  for (const id of pending) {
    if (unverified(id)) continue;
    const reachable = new Map(done);
    for (const p of pending) reachable.set(p, {});
    const r = evaluatePrereq(catalog.get(id)?.prereq ?? null, reachable);
    if (!r.met) {
      unscheduled.push({ courseId: id, reason: `Requires ${r.missing.join(", ")}, which is not completed or planned` });
      pending.delete(id);
    }
  }

  const terms: PlannedTerm[] = [];
  let term = start;
  const maxTerms = opts.maxTerms ?? 16;
  while (pending.size && terms.length < maxTerms) {
    const eligible = [...pending]
      .filter((id) => met(id, done))
      .filter((id) => {
        const offered = catalog.get(id)?.termsOffered;
        return !offered || offered.includes(term.season);
      })
      .sort(cmp);
    const chosen: CourseId[] = [];
    let units = 0;
    for (const id of eligible) {
      const u = catalog.get(id)?.units ?? 3;
      if (units + u > prefs.maxUnits) {
        // A single course larger than the cap still has to go somewhere.
        if (chosen.length === 0 && u > prefs.maxUnits) { chosen.push(id); units += u; break; }
        continue;
      }
      chosen.push(id);
      units += u;
    }
    terms.push({ term, courses: chosen, units });
    for (const id of chosen) { pending.delete(id); done.set(id, {}); }
    term = nextTerm(term);
  }

  for (const id of pending) unscheduled.push({ courseId: id, reason: "Could not be placed within the planning horizon" });
  // Trim trailing empty terms (e.g. waiting on a Fall-only course is fine, but not at the end).
  while (terms.length && terms[terms.length - 1].courses.length === 0) terms.pop();
  return { terms, unscheduled };
}

const SEASON_ORDER = { Winter: 0, Spring: 1, Summer: 2, Fall: 3 } as const;

/**
 * Position of each course / slot in the roadmap (0 = earliest term), for use
 * as the planner's `order` option. Fall comes before Spring within a roadmap
 * year, since roadmap years start in Fall.
 */
export function suggestedOrder(program: Program): Map<string, number> {
  const pos = (g: RequirementGroup) => {
    if (!g.suggestedTerm) return Number.MAX_SAFE_INTEGER;
    const s = g.suggestedTerm.season;
    return g.suggestedTerm.year * 4 + (s === "Fall" ? 0 : SEASON_ORDER[s] + 1);
  };
  const order = new Map<string, number>();
  const set = (id: string, p: number) => order.set(id, Math.min(order.get(id) ?? p, p));
  for (const g of program.groups) {
    const p = pos(g);
    set(SLOT_PREFIX + g.id, p);
    if (g.kind === "allOf" || g.kind === "chooseN" || g.kind === "units") g.courses.forEach((c) => set(c, p));
    if (g.kind === "oneOf") g.options.flat().forEach((c) => set(c, p));
  }
  return order;
}
