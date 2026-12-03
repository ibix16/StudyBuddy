// helpers for the first-run flow. student picks a major + catalog year, we send them
// to the catalog to find that roadmap, then notice when the extension has imported it.
//
// nothing in here knows which programs exist, poids only come from the catalog itself
// (search results or a pasted link)

export const CATALOG_ORIGIN = "https://catalog.sjsu.edu";
// the MyRoadmaps catalog, which holds every year's roadmaps
export const ROADMAPS_CATOID = 10;
// earliest catalog year offered in the picker
const FIRST_YEAR = 2018;

// where students download the importer extension: a zip of the public github repo, whose
// `extension/` folder they load with chrome's "Load unpacked". swap in the chrome web
// store listing if the extension ever gets published there
export const EXTENSION_DOWNLOAD_URL = "https://github.com/ibix16/StudyBuddy/archive/refs/heads/main.zip";

// summary of an imported program, as returned by GET /api/catalog/programs. 
export interface ProgramSummary {
  catoid: number;
  poid: number;
  title: string;
  name: string;
  degree?: string;
  catalogYear?: string;
}

// the trimmed down version of a roadmap that the picker and the api send around
export const toProgramSummary = ({ catoid, poid, title, name, degree, catalogYear }: ProgramSummary): ProgramSummary => ({
  catoid,
  poid,
  title,
  name,
  degree,
  catalogYear,
});

// catalog years, newest first. A new year ("2026-2027") appears each August.
export function catalogYears(now = new Date()): string[] {
  const latest = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  const out: string[] = [];
  for (let y = latest; y >= FIRST_YEAR; y--) out.push(`${y}-${y + 1}`);
  return out;
}

// the Google search query for a major's roadmap, like "SJSU roadmap Computer Science 2024-2025"
export function roadmapSearchQuery(major: string, year: string): string {
  return ["SJSU roadmap", major.trim(), year.trim()].filter(Boolean).join(" ");
}

// a google search for the student's roadmap. they open the catalog.sjsu.edu result for
// thier year, which is where the importer extension runs
export function roadmapSearchUrl(major: string, year: string): string {
  return `https://www.google.com/search?${new URLSearchParams({ q: roadmapSearchQuery(major, year) })}`;
}

export const programUrl = (catoid: number, poid: number) =>
  `${CATALOG_ORIGIN}/preview_program.php?catoid=${catoid}&poid=${poid}`;

// reads catoid/poid from a pasted catalog program link, or returns undefined
export function parseProgramUrl(input: string): { catoid: number; poid: number } | undefined {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return undefined;
  }
  if (url.hostname !== new URL(CATALOG_ORIGIN).hostname) return undefined;
  const catoid = Number(url.searchParams.get("catoid"));
  const poid = Number(url.searchParams.get("poid"));
  return Number.isInteger(catoid) && catoid > 0 && Number.isInteger(poid) && poid > 0 ? { catoid, poid } : undefined;
}

const norm = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim();

// imported programs for this major and year (every degree, like both BA and BS)
export function findPrograms(programs: ProgramSummary[], major: string, year: string): ProgramSummary[] {
  const m = norm(major);
  if (!m) return [];
  return programs.filter((p) => norm(p.name) === m && p.catalogYear === year);
}
