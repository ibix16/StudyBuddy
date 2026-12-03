// this file defines the UI for the "Progress" tab
// the data used by the "Progress" tab is supplied by additional files

"use client";

import { useState } from "react";
import type { CourseId, Roadmap, StudentCourse } from "@/lib/catalog/types";
import type { CourseStatus, GroupStatus } from "@/lib/engine/status";
import { normalizeCourseCode } from "@/lib/student/courseCode";
import type { useStudentState } from "@/lib/student/useStudentState";

type Student = ReturnType<typeof useStudentState>;


// constants used for "Progress" tab
const CHIP: Record<CourseStatus, string> = {
  completed: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
  inProgress: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  planned: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
  available: "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
  blocked: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
};
const LABEL: Record<CourseStatus, string> = {
  completed: "Completed",
  inProgress: "In progress",
  planned: "Planned",
  available: "Can take",
  blocked: "Blocked",
};



// the roadmap laid out by year and term; every requirement is editable in place
// takes in Roadmap, GroupStatus, Student
// builds a lookup from requirement id to GroupStatus (byId),
export function ProgressView({ roadmap, groups, student }: { roadmap: Roadmap; groups: GroupStatus[]; student: Student }) {
  const byId = new Map(groups.map((g) => [g.group.id, g]));
  const years = [...new Set(roadmap.terms.map((t) => t.year))];

  return (
    <div className="space-y-8">
      {years.map((year) => (
        <section key={year}>
          <h2 className="mb-3 text-lg font-semibold">Year {year}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {roadmap.terms
              .filter((t) => t.year === year)
              .map((term) => (
                <div key={term.season} className="rounded-lg border border-neutral-200 dark:border-neutral-800">
                  <h3 className="flex justify-between border-b border-neutral-200 px-3 py-2 text-sm font-medium dark:border-neutral-800">
                    <span>{term.season}</span>
                    <span className="text-neutral-500">{term.units} units</span>
                  </h3>
                  <ul className="divide-y divide-neutral-100 dark:divide-neutral-900">
                    {term.slots.map((slot) => {
                      const g = byId.get(slot.id);
                      return (
                        <li key={slot.id} className="px-3 py-2 text-sm">
                          {g ? (
                            <Requirement g={g} student={student} />
                          ) : (
                            <span className="text-neutral-500 italic">{slot.label}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
          </div>
        </section>
      ))}
      {roadmap.notes && (
        <section>
          <h2 className="mb-2 text-lg font-semibold">Roadmap notes</h2>
          <p className="text-sm whitespace-pre-line text-neutral-600 dark:text-neutral-400">{roadmap.notes}</p>
        </section>
      )}
    </div>
  );
}


// displays circle, filled green when the requirement is met. 
// GEs and electives are displayed differently
function Requirement({ g, student }: { g: GroupStatus; student: Student }) {
  const info = new Map(g.courses.map((c) => [c.courseId, c]));
  const mark = (
    <span
      title={g.satisfied ? "Requirement met" : "Not met yet"}
      className={`mt-0.5 inline-block h-4 w-4 shrink-0 rounded-full border ${
        g.satisfied ? "border-green-600 bg-green-600" : "border-neutral-300 dark:border-neutral-600"
      }`}
    />
  );

  if (g.group.kind === "placeholder") {
    return (
      <div className="flex gap-2">
        {mark}
        <div className="min-w-0 flex-1">
          <div className="flex justify-between gap-2">
            <span>{g.group.label.replace(/\s*\d+(\.\d+)?\s*unit\(s\)\s*$/, "")}</span>
            <span className="shrink-0 text-neutral-500">{g.group.units} u</span>
          </div>
          <Assign groupId={g.group.id} student={student} />
          {g.group.recommended.length > 0 && (
            <div className="mt-1 text-xs text-neutral-500">Suggested: {g.group.recommended.join(", ")}</div>
          )}
        </div>
      </div>
    );
  }

  const options = g.group.kind === "oneOf" ? g.group.options : "courses" in g.group ? g.group.courses.map((c) => [c]) : [];
  return (
    <div className="flex gap-2">
      {mark}
      <div className="min-w-0 flex-1 space-y-1">
        {options.map((opt, i) => (
          <div key={opt.join("+")}>
            {i > 0 && <div className="text-xs text-neutral-400">or</div>}
            {opt.map((id) => (
              <CourseRow key={id} id={id} status={info.get(id)?.status ?? "available"} detail={info.get(id)} student={student} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}


// function responsible for individual class slots
// One course == its code and a status chip
// If a course is blocked -> displays it
function CourseRow({
  id,
  status,
  detail,
  student,
}: {
  id: CourseId;
  status: CourseStatus;
  detail?: { missingPrereqs: CourseId[]; advisories: string[] };
  student: Student;
}) {
  const record = student.state.courses.find((c) => c.courseId === id && !c.appliesTo);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="font-medium">{id}</span>
      <span className={`rounded px-1.5 py-0.5 text-xs ${CHIP[status]}`}>{LABEL[status]}</span>
      {status === "blocked" && detail?.missingPrereqs.length ? (
        <span className="text-xs text-red-700 dark:text-red-400">needs {detail.missingPrereqs.join(", ")}</span>
      ) : null}
      {detail?.advisories.length ? (
        <span className="text-xs text-neutral-500" title={detail.advisories.join("; ")}>
          Note: {detail.advisories[0]}
          {detail.advisories.length > 1 ? ` +${detail.advisories.length - 1}` : ""}
        </span>
      ) : null}
      <span className="ml-auto flex gap-1">
        <StatusSelect record={record} onChange={(s) => student.setCourse(id, s)} />
      </span>
    </div>
  );
}

// defines logic for course dropdown selection 
// Not taken, Completed, In progress or Planned 
// "Completed" means passed: there is no grade input, so a failed course should stay "Not taken"
// student changes call student.setCourse()
function StatusSelect({
  record,
  onChange,
}: {
  record?: StudentCourse;
  onChange: (status: StudentCourse["status"] | null) => void;
}) {
  const cls = "rounded border border-neutral-300 bg-transparent px-1 py-0.5 text-xs dark:border-neutral-700";
  return (
    <select
      aria-label="Status"
      className={cls}
      value={record?.status ?? ""}
      onChange={(e) => onChange((e.target.value || null) as StudentCourse["status"] | null)}
    >
      <option value="">Not taken</option>
      <option value="completed">Completed</option>
      <option value="inProgress">In progress</option>
      <option value="planned">Planned</option>
    </select>
  );
}

// defines logic for GE and elective slots
// normalizeCourseCode() verfies user inputs
function Assign({ groupId, student }: { groupId: string; student: Student }) {
  const assigned = student.state.courses.filter((c) => c.appliesTo === groupId);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();

  return (
    <div className="mt-1 space-y-1">
      {assigned.map((c) => (
        <div key={c.courseId} className="flex items-center gap-2">
          <span className="font-medium">{c.courseId}</span>
          <span className="ml-auto flex gap-1">
            <StatusSelect record={c} onChange={(s) => student.setCourse(c.courseId, s, { appliesTo: groupId })} />
          </span>
        </div>
      ))}
      {assigned.length === 0 && (
        <form
          className="flex flex-wrap items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const normalized = normalizeCourseCode(code);
            if (!normalized) {
              setError(code.trim() ? `"${code.trim()}" isn't a course code. Try e.g. HIST 15A.` : "Type a course code first.");
              return;
            }
            student.setCourse(normalized, "completed", { appliesTo: groupId });
            setCode("");
            setError(undefined);
          }}
        >
          <input
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setError(undefined);
            }}
            placeholder="Add course, e.g. ENGL 1A"
            aria-label="Course code"
            aria-invalid={!!error}
            className="w-40 rounded border border-neutral-300 bg-transparent px-1.5 py-0.5 text-xs dark:border-neutral-700"
          />
          <button type="submit" className="rounded border border-neutral-300 px-2 text-xs dark:border-neutral-700">
            Add
          </button>
          {error && <span className="w-full text-xs text-red-600 dark:text-red-400">{error}</span>}
        </form>
      )}
    </div>
  );
}
