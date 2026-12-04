import { describe, expect, it } from "vitest";
import { catalogYears, findPrograms, parseProgramUrl, roadmapSearchUrl, type ProgramSummary } from "./onboarding";

describe("onboarding helpers", () => {
  it("lists catalog years newest first, adding the new year in August", () => {
    expect(catalogYears(new Date(2026, 6, 31))[0]).toBe("2025-2026");
    const years = catalogYears(new Date(2026, 9, 22));
    expect(years[0]).toBe("2026-2027");
    expect(years.at(-1)).toBe("2018-2019");
  });

  it("builds a Google search for the major's roadmap and year", () => {
    const url = new URL(roadmapSearchUrl(" Computer Science & Linguistics ", "2024-2025"));
    expect(url.origin + url.pathname).toBe("https://www.google.com/search");
    expect(url.searchParams.get("q")).toBe("SJSU roadmap Computer Science & Linguistics 2024-2025");
  });

  it("reads ids from pasted program links only", () => {
    expect(parseProgramUrl("https://catalog.sjsu.edu/preview_program.php?catoid=10&poid=8855&returnto=3")).toEqual({
      catoid: 10,
      poid: 8855,
    });
    expect(parseProgramUrl("https://example.com/preview_program.php?catoid=10&poid=8855")).toBeUndefined();
    expect(parseProgramUrl("https://catalog.sjsu.edu/index.php?catoid=10")).toBeUndefined();
    expect(parseProgramUrl("not a url")).toBeUndefined();
  });

  it("finds imported programs by major name and year", () => {
    const programs: ProgramSummary[] = [
      { catoid: 10, poid: 8855, title: "Computer Science, BS (2023-2024)", name: "Computer Science", degree: "BS", catalogYear: "2023-2024" },
      { catoid: 10, poid: 10435, title: "Computer Science and Linguistics, BS (2024-2025)", name: "Computer Science and Linguistics", degree: "BS", catalogYear: "2024-2025" },
    ];
    expect(findPrograms(programs, "computer science", "2023-2024").map((p) => p.poid)).toEqual([8855]);
    expect(findPrograms(programs, "Computer Science & Linguistics", "2024-2025").map((p) => p.poid)).toEqual([10435]);
    expect(findPrograms(programs, "Computer Science", "2024-2025")).toEqual([]);
    expect(findPrograms(programs, "  ", "2023-2024")).toEqual([]);
  });
});
