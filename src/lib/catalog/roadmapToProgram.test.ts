import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { planSemesters, suggestedOrder } from "../engine/planner";
import { classifyProgram, remainingCourses, SLOT_PREFIX, takenMap, withSlots } from "../engine/status";
import { parseRoadmapPage } from "./acalog/parseRoadmap";
import { roadmapToProgram } from "./roadmapToProgram";
import type { Catalog, StudentCourse } from "./types";

const program = (poid: number) =>
  roadmapToProgram(
    parseRoadmapPage(fs.readFileSync(path.join(__dirname, "acalog/__fixtures__/programs", `catoid-10_poid-${poid}.html`), "utf8")),
    "2026-10-20T00:00:00Z",
  );
const group = (p: ReturnType<typeof program>, id: string) => p.groups.find((g) => g.id === id)!;

// Prerequisites aren't needed for these tests; an empty catalog means "no known prereqs".
const catalog: Catalog = new Map();

describe("roadmapToProgram", () => {
  const cs = program(8855);

  it("carries program identity and total units", () => {
    expect(cs).toMatchObject({
      id: "roadmap-10-8855",
      name: "Computer Science, BS",
      catalogYear: "2023-2024",
      totalUnits: 120,
    });
  });

  it("maps course slots to allOf / oneOf with the suggested term", () => {
    expect(group(cs, "y2-fall-2")).toMatchObject({
      kind: "allOf",
      courses: ["CS 146"],
      suggestedTerm: { year: 2, season: "Fall" },
    });
    expect(group(cs, "y1-fall-1")).toMatchObject({ kind: "oneOf", options: [["CS 46A"], ["CS 46AX"]] });
    expect(group(program(10435), "y1-spring-2")).toMatchObject({
      kind: "oneOf",
      options: [["MATH 30"], ["MATH 30X", "MATH 30W"]],
    });
  });

  it("maps GE and elective slots to placeholders and drops milestones", () => {
    expect(group(cs, "y1-fall-3")).toMatchObject({ kind: "placeholder", category: "ge", units: 3, geAreas: ["D", "US123"] });
    expect(group(cs, "y2-fall-3")).toMatchObject({
      kind: "placeholder",
      category: "elective",
      units: 4,
      recommended: ["PHYS 50", "GEOL 1", "GEOL 7"],
    });
    expect(cs.groups.some((g) => g.label.includes("Apply to Graduate"))).toBe(false);
  });
});

describe("engine on a real roadmap", () => {
  const cs = program(8855);
  const student: StudentCourse[] = [
    { courseId: "CS 46AX", status: "completed" }, // alternative option
    { courseId: "MATH 30", status: "completed" },
    { courseId: "ENGL 1A", status: "completed", appliesTo: "y1-fall-4" }, // GE A2 slot
    { courseId: "CS 46B", status: "inProgress" },
  ];
  const groups = classifyProgram(cs, catalog, student);
  const byId = new Map(groups.map((g) => [g.group.id, g]));

  it("satisfies oneOf by any option and placeholders by assignment", () => {
    expect(byId.get("y1-fall-1")!.satisfied).toBe(true); // CS 46A OR CS 46AX
    expect(byId.get("y1-fall-2")!.satisfied).toBe(true); // MATH 30
    expect(byId.get("y1-fall-4")!).toMatchObject({ satisfied: true, counted: ["ENGL 1A"] });
    expect(byId.get("y1-fall-3")!.satisfied).toBe(false); // GE D, nothing assigned
    expect(byId.get("y1-spring-3")!.satisfied).toBe(true); // CS 46B in progress
  });

  it("lists remaining courses and placeholder slots", () => {
    const remaining = remainingCourses(groups, catalog);
    expect(remaining).toContain("CS 146");
    expect(remaining).toContain(SLOT_PREFIX + "y1-fall-3");
    expect(remaining).not.toContain("CS 46A");
    expect(remaining).not.toContain(SLOT_PREFIX + "y1-fall-4");
  });

  it("plans everything within the cap, following the roadmap's order", () => {
    const remaining = remainingCourses(groups, catalog);
    const plan = planSemesters(
      remaining,
      withSlots(catalog, groups),
      takenMap(student),
      { maxUnits: 15, priorities: [], majorFirst: true },
      { season: "Spring", year: 2027 },
      { order: suggestedOrder(cs) },
    );
    expect(plan.unscheduled).toEqual([]);
    expect(plan.terms.flatMap((t) => t.courses).sort()).toEqual([...remaining].sort());
    for (const t of plan.terms) expect(t.units).toBeLessThanOrEqual(15);
    const termOf = new Map(plan.terms.flatMap((t, i) => t.courses.map((c) => [c, i] as const)));
    expect(termOf.get("CS 146")!).toBeLessThan(termOf.get("CS 154")!);
    expect(termOf.get(SLOT_PREFIX + "y1-fall-3")!).toBeLessThan(termOf.get(SLOT_PREFIX + "y4-spring-3")!);
  });

  it("counts a repeatable course once per completion", () => {
    const comm = program(8852);
    const commGroups = classifyProgram(comm, catalog, [{ courseId: "COMM 198", status: "completed" }]);
    const slots198 = commGroups.filter((g) => g.group.kind === "allOf" && g.group.courses[0] === "COMM 198");
    expect(slots198.map((g) => g.satisfied)).toEqual([true, false]);
    expect(remainingCourses(commGroups, catalog)).toContain("COMM 198");
  });
});
