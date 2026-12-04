import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Roadmap, RoadmapSlot } from "../types";
import { parseRoadmapPage } from "./parseRoadmap";

const fixture = (poid: number) =>
  parseRoadmapPage(
    fs.readFileSync(path.join(__dirname, "__fixtures__/programs", `catoid-10_poid-${poid}.html`), "utf8"),
  );

const slot = (r: Roadmap, year: number, season: string, match: string): RoadmapSlot => {
  const term = r.terms.find((t) => t.year === year && t.season === season)!;
  const s = term.slots.find((x) => x.label.includes(match));
  if (!s) throw new Error(`No slot matching "${match}" in Y${year} ${season}`);
  return s;
};
const codes = (s: RoadmapSlot) => s.options.map((o) => o.map((c) => c.code).join("+"));

describe("parseRoadmapPage — Computer Science, BS (2023-2024)", () => {
  const r = fixture(8855);

  it("reads program identity from the page", () => {
    expect(r).toMatchObject({
      catoid: 10,
      poid: 8855,
      name: "Computer Science",
      degree: "BS",
      catalogYear: "2023-2024",
    });
  });

  it("builds 4 years x Fall/Spring with term units", () => {
    expect(r.terms.map((t) => `${t.year}${t.season[0]}`)).toEqual(["1F", "1S", "2F", "2S", "3F", "3S", "4F", "4S"]);
    expect(r.terms[0].units).toBe(16);
  });

  it("parses single-course slots with coid and units", () => {
    const s = slot(r, 2, "Fall", "CS 146");
    expect(s).toMatchObject({ kind: "course", units: 3 });
    expect(s.options).toEqual([[{ code: "CS 146", coid: 42151, title: "Data Structures and Algorithms" }]]);
  });

  it("reads coids from links that were expanded inline when saved", () => {
    expect(slot(r, 1, "Fall", "CS 46A").options[0][0]).toMatchObject({ code: "CS 46A", coid: 42139 });
  });

  it("treats OR / slash / comma lists as alternatives and keeps unlinked courses", () => {
    expect(codes(slot(r, 1, "Spring", "CS 42"))).toEqual(["CS 42", "MATH 42", "CS 42X", "MATH 42X"]);
    expect(slot(r, 1, "Spring", "CS 42").options[2][0].coid).toBeUndefined();
    expect(codes(slot(r, 3, "Spring", "MATH 142"))).toEqual(["MATH 32", "MATH 32X", "MATH 161A", "MATH 142"]);
  });

  it("separates notes from options", () => {
    const s = slot(r, 1, "Fall", "CS 46A");
    expect(codes(s)).toEqual(["CS 46A", "CS 46AX"]);
    expect(s.note).toMatch(/CS 46AX requires enrollment in CS 46AW/);
  });

  it("classifies GE, elective and milestone slots", () => {
    expect(slot(r, 1, "Fall", "GE Area D")).toMatchObject({ kind: "ge", geAreas: ["D", "US123"], units: 3 });
    expect(slot(r, 3, "Fall", "C1 or C2")).toMatchObject({ kind: "ge", geAreas: ["C1", "C2"] });
    expect(slot(r, 4, "Fall", "SJSU Studies")).toMatchObject({ kind: "ge", geAreas: ["R"] });
    expect(slot(r, 4, "Spring", "Major Elective")).toMatchObject({ kind: "elective", units: 8, options: [] });
    expect(slot(r, 3, "Spring", "Apply to Graduate")).toMatchObject({ kind: "milestone", units: undefined });
  });

  it("keeps recommended courses out of the options", () => {
    const s = slot(r, 2, "Fall", "Approved Science Elective");
    expect(s.kind).toBe("elective");
    expect(s.recommended.map((c) => c.code)).toEqual(["PHYS 50", "GEOL 1", "GEOL 7"]);
    expect(s.recommended[0].coid).toBe(40939);
    expect(s.tags).toEqual(["B1+B3"]);
    expect(slot(r, 1, "Fall", "GE Area A2").recommended.map((c) => c.code)).toEqual(["ENGL 1A"]);
  });

  it("captures roadmap notes and the courses they link", () => {
    expect(r.notes).toMatch(/^This plan assumes readiness for calculus/);
    expect(r.notesCourses.map((c) => c.code)).toContain("CS 116A");
  });
});

describe("parseRoadmapPage — other programs", () => {
  it("parses '(or X and Y)' as a bundled option", () => {
    const r = fixture(10435);
    const s = slot(r, 1, "Spring", "MATH 30");
    expect(codes(s)).toEqual(["MATH 30", "MATH 30X+MATH 30W"]);
    expect(s.tags).toEqual(["B4"]);
  });

  it("parses comma lists without a connective as alternatives", () => {
    expect(codes(slot(fixture(10435), 4, "Spring", "LING 125"))).toEqual(["LING 125", "LING 161", "LING 166", "LING 167"]);
  });

  it("handles a BA roadmap made mostly of GE and elective slots", () => {
    const r = fixture(8852);
    expect(r).toMatchObject({ name: "Communication Studies", degree: "BA", catalogYear: "2023-2024" });
    const ue = slot(r, 2, "Spring", "recommend COMM 10");
    expect(ue).toMatchObject({ kind: "elective", units: 3 });
    expect(ue.recommended.map((c) => c.code)).toEqual(["COMM 10"]);
    expect(codes(slot(r, 1, "Spring", "AFAM 2A"))).toEqual(["AFAM 2A", "AAS 33A", "AMS 1A", "CCS 10A", "HIST 15"]);
  });

  it("parses every saved program without throwing", () => {
    for (const poid of [8855, 10435, 9243, 8852]) {
      const r = fixture(poid);
      expect(r.terms).toHaveLength(8);
      expect(r.terms.every((t) => t.slots.length > 0)).toBe(true);
    }
  });
});
