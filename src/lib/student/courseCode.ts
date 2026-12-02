import type { CourseId } from "../catalog/types";

/**
 * Reads a course code the student typed into catalog form ("hist-15a" ->
 * "HIST 15A"), or returns undefined. Subjects may contain digits ("BUS1 170").
 */
export function normalizeCourseCode(input: string): CourseId | undefined {
  const m = input
    .trim()
    .toUpperCase()
    .match(/^([A-Z][A-Z0-9]{1,5}?)[\s.\-_]*(\d{1,3}[A-Z]{0,3})$/);
  return m ? `${m[1]} ${m[2]}` : undefined;
}
