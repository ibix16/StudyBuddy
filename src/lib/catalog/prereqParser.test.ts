import { describe, expect, it } from "vitest";
import { parsePrereqText } from "./prereqParser";

describe("parsePrereqText", () => {
  it("returns null for empty input", () => {
    expect(parsePrereqText(undefined)).toEqual({ expr: null, confident: true });
  });

  it("parses a single course with a grade minimum", () => {
    const r = parsePrereqText("Prerequisite(s): CS 46A (with a grade of C- or better).");
    expect(r).toEqual({ expr: { type: "course", course: "CS 46A", minGrade: "C-" }, confident: true });
  });

  it("parses and / or with subject carry-over", () => {
    const r = parsePrereqText("CS 46B and (MATH 30 or 30P)");
    expect(r.confident).toBe(true);
    expect(r.expr).toEqual({
      type: "and",
      of: [
        { type: "course", course: "CS 46B" },
        { type: "or", of: [{ type: "course", course: "MATH 30" }, { type: "course", course: "MATH 30P" }] },
      ],
    });
  });

  it("resolves comma lists by their final connective", () => {
    expect(parsePrereqText("MATH 30, MATH 31, or MATH 32").expr).toEqual({
      type: "or",
      of: ["MATH 30", "MATH 31", "MATH 32"].map((course) => ({ type: "course", course })),
    });
  });

  it("joins '; or instructor consent' as an OR branch", () => {
    const r = parsePrereqText("CS 46B and MATH 42; or instructor consent.");
    expect(r.confident).toBe(true);
    expect(r.expr).toEqual({
      type: "or",
      of: [
        { type: "and", of: [{ type: "course", course: "CS 46B" }, { type: "course", course: "MATH 42" }] },
        { type: "other", text: "Instructor consent", kind: "consent" },
      ],
    });
  });

  it("flags mixed and/or without parentheses as not confident", () => {
    expect(parsePrereqText("CS 46B and MATH 42 or MATH 42X").confident).toBe(false);
  });

  it("does not read unit counts as course numbers", () => {
    const r = parsePrereqText("CS 46B and completion of 6 units of GE");
    expect(r.expr).toEqual({ type: "course", course: "CS 46B" });
  });

  it("ignores corequisite text", () => {
    expect(parsePrereqText("CS 46B. Corequisite(s): CS 47").expr).toEqual({ type: "course", course: "CS 46B" });
  });

  describe("real SJSU prerequisite text", () => {
    it("CS 152: quoted grade and major restriction", () => {
      const r = parsePrereqText(
        'CS 151 or CMPE 135 (with a grade of "C-" or better); Computer Science or Software Engineering Majors only.',
      );
      expect(r.confident).toBe(true);
      expect(r.expr).toEqual({
        type: "and",
        of: [
          {
            type: "or",
            of: [
              { type: "course", course: "CS 151", minGrade: "C-" },
              { type: "course", course: "CMPE 135", minGrade: "C-" },
            ],
          },
          { type: "other", text: "Major restriction", kind: "major" },
        ],
      });
    });

    it("CS 46A: placement OR course, AND major, OR consent", () => {
      const r = parsePrereqText(
        "Math Enrollment Category M-I, M-II, or M-III, or MATH 1 with a grade of C- or better; and a major of " +
          "Computer Science, Data Science, Mathematics, or Undeclared; or instructor consent.",
      );
      expect(r.confident).toBe(true);
      expect(r.expr).toEqual({
        type: "or",
        of: [
          {
            type: "and",
            of: [
              {
                type: "or",
                of: [
                  { type: "other", text: "Math enrollment category (placement)", kind: "placement" },
                  { type: "course", course: "MATH 1", minGrade: "C-" },
                ],
              },
              { type: "other", text: "Major restriction", kind: "major" },
            ],
          },
          { type: "other", text: "Instructor consent", kind: "consent" },
        ],
      });
    });

    it("CS 146: conditional prerequisite goes to the LLM", () => {
      const r = parsePrereqText(
        "MATH 30, MATH 42, CS 46B, and [(CS 48 or CS 49J) if CS 46B was not in Java], each with a grade of C- or better; " +
          "Computer Science majors only; or instructor consent.",
      );
      expect(r.confident).toBe(false);
    });

    it("MATH 42: placement / AP waivers go to the LLM", () => {
      const r = parsePrereqText(
        "Math Enrollment Category M-I or M-II and satisfactory score on the Precalculus Proficiency Assessment; AP Calculus AB " +
          "score 3 to 5 to waive the exam; MATH 19 with a grade of C- or better to waive the exam.",
      );
      expect(r.confident).toBe(false);
    });
  });
});
