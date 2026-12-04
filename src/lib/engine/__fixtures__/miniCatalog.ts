// Test fixture only: a small synthetic catalog shaped like a CS major.
// Real program data always comes from the CatalogProvider at runtime.
import { parsePrereqText } from "../../catalog/prereqParser";
import type { Catalog, Course, Program } from "../../catalog/types";

const rows: [string, string, number, string?][] = [
  ["CS 46A", "Intro to Programming", 4],
  ["CS 46B", "Intro to Data Structures", 4, "CS 46A with a grade of C- or better"],
  ["MATH 30", "Calculus I", 3],
  ["MATH 42", "Discrete Mathematics", 3, "MATH 30 or MATH 30P"],
  ["CS 47", "Computer Organization", 3, "CS 46B"],
  ["CS 146", "Data Structures and Algorithms", 3, "CS 46B and MATH 42 (with a grade of C- or better in each); or instructor consent"],
  ["CS 151", "Object-Oriented Design", 3, "CS 46B with a grade of C- or better"],
  ["CS 157A", "Database Management Systems", 3, "CS 146"],
  ["CS 160", "Software Engineering", 3, "CS 151"],
  ["CS 166", "Information Security", 3, "CS 146"],
];

export const miniCatalog: Catalog = new Map(
  rows.map(([id, title, units, prereqText]): [string, Course] => {
    const [subject, number] = id.split(" ");
    const parsed = parsePrereqText(prereqText);
    return [id, { id, subject, number, title, units, prereqText, prereq: parsed.expr, prereqConfident: parsed.confident, linkedCourses: [] }];
  }),
);

export const miniProgram: Program = {
  id: "test-bs-cs",
  name: "Computer Science, BS (fixture)",
  catalogYear: "2025-2026",
  catoid: 0,
  poid: 0,
  sourceUrl: "fixture",
  fetchedAt: "2026-10-20T00:00:00Z",
  groups: [
    { kind: "allOf", id: "core", label: "Core", courses: ["CS 46A", "CS 46B", "MATH 30", "MATH 42", "CS 47", "CS 146", "CS 151"] },
    { kind: "chooseN", id: "electives", label: "Choose 2 electives", n: 2, courses: ["CS 157A", "CS 160", "CS 166"] },
  ],
};
