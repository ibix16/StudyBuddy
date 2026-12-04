import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseCoursePage } from "./parseCourse";

const fixture = (coid: number) =>
  parseCoursePage(fs.readFileSync(path.join(__dirname, "__fixtures__/courses", `catoid-10_coid-${coid}.html`), "utf8"));

describe("parseCoursePage", () => {
  it("reads identity, units, description and grading", () => {
    const c = fixture(42151);
    expect(c).toMatchObject({
      id: "CS 146",
      subject: "CS",
      number: "146",
      title: "Data Structures and Algorithms",
      units: 3,
      catoid: 10,
      coid: 42151,
      grading: "Letter Graded",
      sourceUrl: "https://catalog.sjsu.edu/preview_course_nopop.php?catoid=10&coid=42151",
    });
    expect(c.description).toMatch(/^Implementations of advanced tree structures/);
    expect(c.description).not.toMatch(/Prerequisite/);
  });

  it("keeps the prerequisite text verbatim and collects linked courses with coids", () => {
    const c = fixture(42151);
    expect(c.prereqText).toMatch(/^MATH 30, MATH 42, CS 46B, and \[\(CS 48 or CS 49J\) if CS 46B was not in Java\]/);
    expect(c.prereqText).toMatch(/or instructor consent\.$/);
    expect(c.linkedCourses).toEqual([
      { code: "MATH 30", coid: 41218 },
      { code: "MATH 42", coid: 44161 },
      { code: "CS 46B", coid: 42140 },
      { code: "CS 48", coid: 131522 },
      { code: "CS 49J", coid: 42197 },
    ]);
  });

  it("separates corequisites from prerequisites", () => {
    const c = fixture(44161);
    expect(c.id).toBe("MATH 42");
    expect(c.prereqText).toMatch(/^Math Enrollment Category M-I or M-II/);
    expect(c.prereqText).not.toMatch(/Corequisite/);
    expect(c.coreqText).toMatch(/^MATH 42W for students/);
    // This page names its courses in plain text (no links), so nothing is collected.
    expect(c.linkedCourses).toEqual([]);
    // Placement/AP alternatives are beyond the deterministic parser: flagged for the LLM.
    expect(c.prereqConfident).toBe(false);
    expect(c.grading).toBe("Letter Graded.");
    expect(c.notes).toMatch(/^Cross-listed with CS 42\./);
  });

  it("parses every saved course page", () => {
    const ids = [42139, 42151, 42155, 44161].map((coid) => fixture(coid).id);
    expect(ids).toEqual(["CS 46A", "CS 146", "CS 152", "MATH 42"]);
    expect(fixture(42139)).toMatchObject({ units: 4, linkedCourses: [{ code: "MATH 1", coid: 41280 }] });
  });

  it("uses the requested ids when the page has no favorites link", () => {
    const raw = fs.readFileSync(path.join(__dirname, "__fixtures__/courses/catoid-10_coid-42151.html"), "utf8");
    const stripped = raw.replace(/<a[^>]*portfolio_nopop[^>]*>[\s\S]*?<\/a>/g, "");
    expect(stripped).not.toMatch(/portfolio_nopop/);
    expect(() => parseCoursePage(stripped)).toThrow(/missing course id/);
    expect(parseCoursePage(stripped, { catoid: 10, coid: 42151 })).toMatchObject({ id: "CS 146", catoid: 10, coid: 42151 });
  });
});
