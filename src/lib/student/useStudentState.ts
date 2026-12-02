// this file is responsible for reading and writing a students courses and preferences in localStorage
// written to ; ara:v1:student:<programId> 

"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { CourseId, StudentCourse } from "../catalog/types";
import type { Season } from "../engine/planner";

/**
 * Per-program student data in localStorage (temporary, until persistant storage).
 * Read through useSyncExternalStore so the server render and first client
 * render agree (empty state), then the saved data appears.
 */
export interface StudentState {
  courses: StudentCourse[];
  prefs: { maxUnits: number; majorFirst: boolean; startSeason: Season; startYear: number };
}

const EMPTY: StudentState = {
  courses: [],
  prefs: { maxUnits: 15, majorFirst: true, startSeason: "Spring", startYear: new Date().getFullYear() + 1 },
};

const keyFor = (programId: string) => `ara:v1:student:${programId}`;
const listeners = new Set<() => void>();
const snapshots = new Map<string, { raw: string | null; state: StudentState }>();


// returns a program from localStorage
function read(programId: string): StudentState {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(keyFor(programId));
  } catch {
    // Storage unavailable (private mode, blocked): behave as empty.
  }
  const cached = snapshots.get(programId);
  if (cached && cached.raw === raw) return cached.state;
  let state = EMPTY;
  try {
    if (raw) state = { ...EMPTY, ...JSON.parse(raw), prefs: { ...EMPTY.prefs, ...JSON.parse(raw).prefs } };
  } catch {
    state = EMPTY;
  }
  snapshots.set(programId, { raw, state });
  return state;
}

// writes a program to localStorage
function write(programId: string, state: StudentState) {
  try {
    localStorage.setItem(keyFor(programId), JSON.stringify(state));
  } catch {
    // Ignore quota / availability errors; the in-memory snapshot still updates below.
    snapshots.set(programId, { raw: JSON.stringify(state), state });
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = () => listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useStudentState(programId: string) {
  const state = useSyncExternalStore(subscribe, () => read(programId), () => EMPTY);

  const update = useCallback((fn: (s: StudentState) => StudentState) => write(programId, fn(read(programId))), [programId]);

  /** Sets (or clears, with status null) the record for a course, optionally tied to a requirement. */
  const setCourse = useCallback(
    (courseId: CourseId, status: StudentCourse["status"] | null, extra: { appliesTo?: string } = {}) =>
      update((s) => {
        const same = (c: StudentCourse) => c.courseId === courseId && c.appliesTo === extra.appliesTo;
        const others = s.courses.filter((c) => !same(c));
        if (!status) return { ...s, courses: others };
        const next: StudentCourse = { courseId, status, ...(extra.appliesTo ? { appliesTo: extra.appliesTo } : {}) };
        return { ...s, courses: [...others, next] };
      }),
    [update],
  );

  const setPrefs = useCallback(
    (prefs: Partial<StudentState["prefs"]>) => update((s) => ({ ...s, prefs: { ...s.prefs, ...prefs } })),
    [update],
  );

  return { state, setCourse, setPrefs, reset: () => update(() => EMPTY) };
}
