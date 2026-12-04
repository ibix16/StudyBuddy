import { describe, expect, it } from "vitest";
import type { StudentCourse } from "../catalog/types";
import { miniCatalog, miniProgram } from "./__fixtures__/miniCatalog";
import { buildPrereqGraph, findCycle } from "./graph";
import { evaluatePrereq } from "./prereq";
import { estimateSemesters, planSemesters } from "./planner";
import { classifyProgram, courseStatus, remainingCourses, takenMap } from "./status";

const freshman: StudentCourse[] = [
  { courseId: "CS 46A", status: "completed" },
  { courseId: "MATH 30", status: "completed" },
  { courseId: "CS 46B", status: "inProgress" },
];

describe("prereq evaluation", () => {
  it("counts a completed course as passed, even when the catalog states a minimum grade", () => {
    // CS 46B requires "CS 46A with a grade of C- or better"; grades aren't tracked, so completed = passed.
    const prereq = miniCatalog.get("CS 46B")!.prereq;
    expect(evaluatePrereq(prereq, takenMap([{ courseId: "CS 46A", status: "completed" }]))).toMatchObject({ met: true, missing: [] });
    expect(evaluatePrereq(prereq, takenMap([]))).toMatchObject({ met: false, missing: ["CS 46A"] });
  });

  it("ignores grades saved by older versions", () => {
    // localStorage written before grades were removed, read back the way useStudentState does.
    const legacy: StudentCourse[] = JSON.parse('[{ "courseId": "CS 46A", "status": "completed", "grade": "F" }]');
    expect(evaluatePrereq(miniCatalog.get("CS 46B")!.prereq, takenMap(legacy)).met).toBe(true);
  });

  it("does not count planned courses toward prerequisites", () => {
    const r = evaluatePrereq(miniCatalog.get("CS 46B")!.prereq, takenMap([{ courseId: "CS 46A", status: "planned" }]));
    expect(r).toMatchObject({ met: false, missing: ["CS 46A"] });
  });

  it("treats instructor consent as advisory, not as satisfying the course branch", () => {
    const r = evaluatePrereq(miniCatalog.get("CS 146")!.prereq, takenMap(freshman));
    expect(r.met).toBe(false);
    expect(r.missing).toEqual(["MATH 42"]);
    expect(r.advisories).toContain("Instructor consent");
  });
});

describe("status", () => {
  it("labels courses completed / in progress / available / blocked", () => {
    const s = (id: string) => courseStatus(id, miniCatalog, freshman).status;
    expect(s("CS 46A")).toBe("completed");
    expect(s("CS 46B")).toBe("inProgress");
    expect(s("CS 47")).toBe("available"); // in-progress prereq counts tentatively
    expect(s("CS 146")).toBe("blocked");
  });

  it("tracks group progress and remaining courses", () => {
    const groups = classifyProgram(miniProgram, miniCatalog, freshman);
    expect(groups[0].progress).toEqual({ done: 3, needed: 7 });
    expect(groups[1].progress).toEqual({ done: 0, needed: 2 });
    expect(remainingCourses(groups, miniCatalog)).toHaveLength(4 + 2);
  });
});

describe("graph", () => {
  it("builds an acyclic prerequisite graph with OR junctions", () => {
    const g = buildPrereqGraph(["CS 157A"], miniCatalog);
    expect(findCycle(g)).toBeNull();
    expect(g.edges).toContainEqual({ from: "CS 146", to: "CS 157A", minGrade: undefined });
    expect(g.nodes.some((n) => n.kind === "or")).toBe(true); // MATH 30 or MATH 30P
  });

  it("detects cycles", () => {
    expect(findCycle({ nodes: [{ id: "A", kind: "course" }, { id: "B", kind: "course" }], edges: [{ from: "A", to: "B" }, { from: "B", to: "A" }] })).toEqual(["A", "B", "A"]);
  });
});

describe("planner", () => {
  const groups = classifyProgram(miniProgram, miniCatalog, freshman);
  const toPlan = remainingCourses(groups, miniCatalog);
  const taken = takenMap(freshman);

  it("estimates semesters from chain length and units", () => {
    const e = estimateSemesters(toPlan, miniCatalog, 6);
    expect(e.chain).toBe(3); // MATH 42 -> CS 146 -> CS 157A
    expect(e.semesters).toBe(Math.max(3, Math.ceil(e.units / 6)));
  });

  it("never schedules a course before its prerequisites or over the cap", () => {
    const plan = planSemesters(toPlan, miniCatalog, taken, { maxUnits: 6, priorities: [], majorFirst: true }, { season: "Spring", year: 2027 });
    expect(plan.unscheduled).toEqual([]);
    const termOf = new Map(plan.terms.flatMap((t, i) => t.courses.map((c) => [c, i] as const)));
    expect(termOf.get("MATH 42")!).toBeLessThan(termOf.get("CS 146")!);
    expect(termOf.get("CS 146")!).toBeLessThan(termOf.get("CS 157A") ?? termOf.get("CS 166")!);
    for (const t of plan.terms) expect(t.units).toBeLessThanOrEqual(6);
  });
});

describe("unverified prerequisites", () => {
  // CS 146's real text has a conditional the deterministic parser can't express.
  const catalog = new Map(miniCatalog);
  catalog.set("CS 146", {
    ...miniCatalog.get("CS 146")!,
    prereq: {
      type: "and",
      of: [
        { type: "course", course: "MATH 42" },
        { type: "course", course: "CS 48" }, // only needed "if CS 46B was not in Java"
      ],
    },
    prereqConfident: false,
  });
  const student: StudentCourse[] = [{ courseId: "MATH 42", status: "completed" }];

  it("advise instead of blocking", () => {
    const s = courseStatus("CS 146", catalog, student);
    expect(s.status).toBe("available");
    expect(s.advisories[0]).toMatch(/Unverified prerequisites.*CS 48/);
  });

  it("still order courses within the plan but never make one unschedulable", () => {
    const plan = planSemesters(
      ["CS 146", "CS 157A"],
      catalog,
      takenMap(student),
      { maxUnits: 3, priorities: [], majorFirst: false },
      { season: "Fall", year: 2027 },
    );
    expect(plan.unscheduled).toEqual([]);
    expect(plan.terms.map((t) => t.courses)).toEqual([["CS 146"], ["CS 157A"]]);
  });
});
