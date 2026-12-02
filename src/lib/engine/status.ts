// this file is responsible for deciding what every chip and circle shows (Progress tab)
// the "engine"

import type { Catalog, CourseId, Program, RequirementGroup, StudentCourse } from "../catalog/types";
import { evaluatePrereq, type Taken } from "./prereq";

export type CourseStatus = "completed" | "inProgress" | "planned" | "available" | "blocked";

export interface CourseStatusInfo {
  courseId: CourseId;
  status: CourseStatus;
  missingPrereqs: CourseId[];
  advisories: string[];
}

export interface GroupStatus {
  group: RequirementGroup;
  satisfied: boolean;
  /** Progress toward the group: courses (allOf/chooseN) or units (units). */
  progress: { done: number; needed: number };
  courses: CourseStatusInfo[];
  /** Courses whose credit this group actually used. */
  counted: CourseId[];
}



/**
 * Lists courses that count toward prerequisites: completed (= passed) and in
 * progress (tentatively). Planned courses do not count. Grades are not tracked,
 * so any grade still stored from older versions is ignored.
 */
export function takenMap(student: StudentCourse[]): Map<CourseId, Taken> {
  const m = new Map<CourseId, Taken>();
  for (const s of student) {
    if (s.status === "completed") m.set(s.courseId, {});
    else if (s.status === "inProgress" && !m.has(s.courseId)) m.set(s.courseId, {});
  }
  return m;
}


// returns courses completed or in progress
// if not completed or in progress --> returns available or blocked courses
export function courseStatus(courseId: CourseId, catalog: Catalog, student: StudentCourse[], taken = takenMap(student)): CourseStatusInfo {

  const record = student.find((s) => s.courseId === courseId && s.status === "completed")
    ?? student.find((s) => s.courseId === courseId);
  if (record?.status === "completed" || record?.status === "inProgress") {
    return { courseId, status: record.status, missingPrereqs: [], advisories: [] };
  }
  const course = catalog.get(courseId);
  const r = evaluatePrereq(course?.prereq ?? null, taken);

  // if prereq not met & we are not confident on text --> do not block 
  if (!r.met && course && !course.prereqConfident) {
    // The prerequisite text wasn't fully understood (e.g. conditionals, waivers): advise, don't block.
    const advisory = `Unverified prerequisites (check the catalog): ${r.missing.join(", ")}`;
    return { courseId, status: record?.status === "planned" ? "planned" : "available", missingPrereqs: [], advisories: [advisory, ...r.advisories] };
  }
  const status: CourseStatus = record?.status === "planned" ? "planned" : r.met ? "available" : "blocked";
  return { courseId, status, missingPrereqs: r.missing, advisories: r.advisories };
}

/** Stand-in planner ids for unfilled GE / elective placeholders: "slot:<groupId>". */
export const SLOT_PREFIX = "slot:";
export const isSlotId = (id: CourseId) => id.startsWith(SLOT_PREFIX);

const KIND_ORDER: Record<RequirementGroup["kind"], number> = {
  allOf: 0, oneOf: 1, chooseN: 2, units: 3, placeholder: 4, unparsed: 5,
};



/**
 * Classifies every requirement group.
 *
 * Each completed / in-progress record is one credit that fills at most one
 * group. A record with `appliesTo` is reserved for that group. 
 * Unassigned credits fill groups from least to most flexible: allOf, oneOf, chooseN, units; 
 */
export function classifyProgram(program: Program, catalog: Catalog, student: StudentCourse[]): GroupStatus[] {
  const taken = takenMap(student);
  const pool = new Map<CourseId, number>();
  const reserved = new Map<string, CourseId[]>();
  for (const s of student) {
    if (s.status === "planned") continue;
    if (s.appliesTo) reserved.set(s.appliesTo, [...(reserved.get(s.appliesTo) ?? []), s.courseId]);
    else pool.set(s.courseId, (pool.get(s.courseId) ?? 0) + 1);
  }

  /** Takes one credit for `id`, preferring one reserved for this group. */
  const take = (groupId: string, id: CourseId): boolean => {
    const mine = reserved.get(groupId);
    const i = mine?.indexOf(id) ?? -1;
    if (i >= 0) { mine!.splice(i, 1); return true; }
    const n = pool.get(id) ?? 0;
    if (n > 0) { pool.set(id, n - 1); return true; }
    return false;
  };
  const has = (groupId: string, id: CourseId) => (reserved.get(groupId)?.includes(id) ?? false) || (pool.get(id) ?? 0) > 0;
  const info = (id: CourseId) => courseStatus(id, catalog, student, taken);

  const order = [...program.groups].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
  const results = new Map<string, GroupStatus>();

  for (const group of order) {
    let done = 0;
    let needed = 0;
    let ids: CourseId[] = [];
    const counted: CourseId[] = [];
    const credit = (id: CourseId) => take(group.id, id) && counted.push(id) > 0;
    switch (group.kind) {
      case "unparsed":
        break;
      case "allOf":
        ids = group.courses;
        needed = ids.length;
        for (const id of ids) if (credit(id)) done++;
        break;
      case "oneOf": {
        ids = [...new Set(group.options.flat())];
        needed = 1;
        const hit = group.options.find((opt) => opt.every((id) => has(group.id, id)));
        if (hit) { hit.forEach(credit); done = 1; }
        break;
      }
      case "chooseN":
        ids = group.courses;
        needed = group.n;
        for (const id of ids) if (done < needed && credit(id)) done++;
        break;
      case "units":
        ids = group.courses;
        needed = group.units;
        for (const id of ids) if (done < needed && credit(id)) done += catalog.get(id)?.units ?? 0;
        break;
      case "placeholder": {
        const assigned = reserved.get(group.id) ?? [];
        ids = [...assigned, ...group.recommended.filter((r) => !assigned.includes(r))];
        needed = group.units;
        for (const id of [...assigned]) if (done < needed && credit(id)) done += catalog.get(id)?.units ?? 3;
        break;
      }
    }
    const satisfied = group.kind !== "unparsed" && done >= needed;
    results.set(group.id, { group, satisfied, progress: { done, needed }, courses: ids.map(info), counted });
  }
  return program.groups.map((g) => results.get(g.id)!);
}

const RANK: Record<CourseStatus, number> = { planned: 0, available: 1, blocked: 2, completed: -1, inProgress: -1 };



/**
 * What is still left to plan: real course ids for course requirements (the
 * most reachable option for oneOf / choose groups) and a `slot:<groupId>` id for
 * every unfilled placeholder. Pair with `withSlots` so the planner knows their units.
 */
export function remainingCourses(groups: GroupStatus[], catalog: Catalog): CourseId[] {
  const out: CourseId[] = [];
  for (const g of groups) {
    if (g.satisfied) continue;
    const statusOf = new Map(g.courses.map((c) => [c.courseId, c.status]));
    // Open = this group didn't get credit for it 
    const open = (id: CourseId) => !g.counted.includes(id);
    switch (g.group.kind) {
      case "allOf":
        out.push(...g.group.courses.filter(open));
        break;
      case "oneOf": {
        // Cheapest option: fewest open courses, then most reachable (planned < available < blocked).
        const score = (opt: CourseId[]) => {
          const rest = opt.filter(open);
          return [rest.length, Math.max(0, ...rest.map((id) => RANK[statusOf.get(id) ?? "available"]))];
        };
        const best = [...g.group.options].sort((a, b) => {
          const [x, y] = [score(a), score(b)];
          return x[0] - y[0] || x[1] - y[1];
        })[0];
        out.push(...best.filter(open));
        break;
      }
      case "chooseN":
      case "units": {
        const sorted = g.group.courses.filter(open).sort((a, b) => RANK[statusOf.get(a)!] - RANK[statusOf.get(b)!]);
        let left = g.progress.needed - g.progress.done;
        for (const id of sorted) {
          if (left <= 0) break;
          if (out.includes(id)) continue;
          out.push(id);
          left -= g.group.kind === "units" ? (catalog.get(id)?.units ?? 3) : 1;
        }
        break;
      }
      case "placeholder":
        out.push(SLOT_PREFIX + g.group.id);
        break;
      case "unparsed":
        break;
    }
  }
  return [...new Set(out)];
}

/** Adds a stand-in course for each unfilled placeholder so the planner can schedule its units. */
export function withSlots(catalog: Catalog, groups: GroupStatus[]): Catalog {
  const out = new Map(catalog);
  for (const g of groups) {
    if (g.group.kind !== "placeholder" || g.satisfied) continue;
    const id = SLOT_PREFIX + g.group.id;
    out.set(id, {
      id,
      subject: "",
      number: "",
      title: g.group.label,
      units: Math.max(0, g.progress.needed - g.progress.done),
      prereq: null,
      prereqConfident: true,
      linkedCourses: [],
    });
  }
  return out;
}
