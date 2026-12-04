import { describe, expect, it } from "vitest";
import { normalizeCourseCode } from "./courseCode";

describe("normalizeCourseCode", () => {
  it("accepts the ways students type course codes", () => {
    expect(normalizeCourseCode("HIST 15A")).toBe("HIST 15A");
    expect(normalizeCourseCode(" hist15a ")).toBe("HIST 15A");
    expect(normalizeCourseCode("Hist-15A")).toBe("HIST 15A");
    expect(normalizeCourseCode("pols  15")).toBe("POLS 15");
    expect(normalizeCourseCode("CS146")).toBe("CS 146");
    expect(normalizeCourseCode("BUS1 170")).toBe("BUS1 170");
  });

  it("rejects things that aren't a single course code", () => {
    expect(normalizeCourseCode("")).toBeUndefined();
    expect(normalizeCourseCode("HIST 15A or POLS 15")).toBeUndefined();
    expect(normalizeCourseCode("Area D")).toBeUndefined();
  });
});
