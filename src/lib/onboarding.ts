/**
 * Helpers for the 1st flow: the student names a major and catalog year,
 * we send them to the official catalog to find and import that roadmap, then
 * spot it once the extension has imported it.
 *
 * Nothing here knows which programs exist: program ids (poid) only come from
 * the catalog itself, via search results or a pasted link.
 */

export const CATALOG_ORIGIN = "https://catalog.sjsu.edu";
/** The MyRoadmaps catalog, which holds every year's roadmaps. */
export const ROADMAPS_CATOID = 10;
/** Earliest catalog year offered in the picker. */
const FIRST_YEAR = 2018;

/**
 * Where students download the importer extension: a zip of the public GitHub repo, whose
 * `extension/` folder they load with Chrome's "Load unpacked". Replace with the Chrome Web
 * Store listing if the extension is published there.
 */
export const EXTENSION_DOWNLOAD_URL = "https://github.com/ibix16/StudyBuddy/archive/refs/heads/main.zip";

// Summary of an imported program, as returned by GET /api/catalog/programs. 
export interface ProgramSummary {
  catoid: number;
  poid: number;
  title: string;
  name: string;
  degree?: string;
  catalogYear?: string;
}

// Catalog years, newest first. A new year ("2026-2027") appears each August.
export function catalogYears(now = new Date()): string[] {
  const latest = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  const out: string[] = [];
  for (let y = latest; y >= FIRST_YEAR; y--) out.push(`${y}-${y + 1}`);
  return out;
}

/** The Google search query for a major's roadmap, e.g. "SJSU roadmap Computer Science 2024-2025". */
export function roadmapSearchQuery(major: string, year: string): string {
  return ["SJSU roadmap", major.trim(), year.trim()].filter(Boolean).join(" ");
}

/**
 * A Google search for the student's roadmap. The student opens the catalog.sjsu.edu
 * result for their year, where the importer extension runs.
 */
export function roadmapSearchUrl(major: string, year: string): string {
  return `https://www.google.com/search?${new URLSearchParams({ q: roadmapSearchQuery(major, year) })}`;
}

export const programUrl = (catoid: number, poid: number) =>
  `${CATALOG_ORIGIN}/preview_program.php?catoid=${catoid}&poid=${poid}`;

/** Reads catoid/poid from a pasted catalog program link, or returns undefined. */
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

/** Imported programs for this major and year (every degree, e.g. both BA and BS). */
export function findPrograms(programs: ProgramSummary[], major: string, year: string): ProgramSummary[] {
  const m = norm(major);
  if (!m) return [];
  return programs.filter((p) => norm(p.name) === m && p.catalogYear === year);
}
