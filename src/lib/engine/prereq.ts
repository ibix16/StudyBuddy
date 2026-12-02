// responsible for defining logic that verifies prereqs 

import type { CourseId, PrereqExpr } from "../catalog/types";

/**
 * A course the student has taken (completed = passed) or is taking. Student grades
 * are not tracked, so a course's catalog `minGrade` is informational only.
 */
export type Taken = Record<string, never>;

export interface PrereqResult {
  met: boolean;
  /** Course ids that would need to be taken to satisfy the expression (first OR branch is suggested). */
  missing: CourseId[];
  /** Non-course conditions (consent, standing) the student should check themselves. */
  advisories: string[];
}

/** Anything that can say whether a course counts as taken; a Map works. */
export interface TakenLookup {
  get(courseId: CourseId): Taken | undefined;
}


// walks a course's prerequisite tree
// returns if it's met, what's missing and any notes.
export function evaluatePrereq(expr: PrereqExpr | null, taken: TakenLookup): PrereqResult {
  if (!expr) return { met: true, missing: [], advisories: [] };
  switch (expr.type) {
    case "course": {
      const met = taken.get(expr.course) !== undefined;
      return { met, missing: met ? [] : [expr.course], advisories: [] };
    }
    case "other":
      return { met: true, missing: [], advisories: [expr.text] };
    case "and": {
      const rs = expr.of.map((e) => evaluatePrereq(e, taken));
      return {
        met: rs.every((r) => r.met),
        missing: rs.flatMap((r) => r.missing),
        advisories: rs.flatMap((r) => r.advisories),
      };
    }
    case "or": {
      // Consent / unclassified branches need a human decision, so they never satisfy an OR
      // on their own; placement, exam, major and standing branches do (with an advisory).
      const rs = expr.of.map((e) => ({ e, r: evaluatePrereq(e, taken) }));
      const branches = rs.filter(({ e }) => !needsDecision(e));
      const advisories = rs.filter(({ e }) => needsDecision(e)).flatMap(({ r }) => r.advisories);
      if (branches.length === 0) return { met: true, missing: [], advisories };
      const hit = branches.find(({ r }) => r.met);
      if (hit) return { met: true, missing: [], advisories: [...hit.r.advisories] };
      const cheapest = branches.reduce((a, b) => (b.r.missing.length < a.r.missing.length ? b : a));
      return { met: false, missing: cheapest.r.missing, advisories };
    }
  }
}

function needsDecision(e: PrereqExpr): boolean {
  return e.type === "other" && (!e.kind || e.kind === "consent" || e.kind === "condition");
}

/** Every course id referenced anywhere in the expression. */
export function referencedCourses(expr: PrereqExpr | null): CourseId[] {
  if (!expr) return [];
  if (expr.type === "course") return [expr.course];
  if (expr.type === "other") return [];
  return expr.of.flatMap(referencedCourses);
}
