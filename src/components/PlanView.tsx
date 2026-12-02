"use client";

import { useMemo } from "react";
import type { Catalog, Program } from "@/lib/catalog/types";
import { estimateSemesters, planSemesters, suggestedOrder } from "@/lib/engine/planner";
import { isSlotId, remainingCourses, takenMap, withSlots, type GroupStatus } from "@/lib/engine/status";
import type { useStudentState } from "@/lib/student/useStudentState";

type Student = ReturnType<typeof useStudentState>;

export function PlanView({
  program,
  catalog,
  groups,
  student,
}: {
  program: Program;
  catalog: Catalog;
  groups: GroupStatus[];
  student: Student;
}) {
  const { prefs, courses } = student.state;

  const result = useMemo(() => {
    const remaining = remainingCourses(groups, catalog);
    const full = withSlots(catalog, groups);
    const placeholders = new Map(groups.map((g) => [g.group.id, g.group]));
    const isMajor = (id: string) => {
      const g = isSlotId(id) ? placeholders.get(id.slice(5)) : undefined;
      return !(g?.kind === "placeholder" && g.category === "ge");
    };
    const plan = planSemesters(
      remaining,
      full,
      takenMap(courses),
      { maxUnits: prefs.maxUnits, priorities: [], majorFirst: prefs.majorFirst },
      { season: prefs.startSeason, year: prefs.startYear },
      { order: suggestedOrder(program), isMajor },
    );
    return { plan, estimate: estimateSemesters(remaining, full, prefs.maxUnits), full };
  }, [groups, catalog, courses, prefs, program]);

  const { plan, estimate, full } = result;
  const input = "rounded border border-neutral-300 bg-transparent px-2 py-1 text-sm dark:border-neutral-700";

  return (
    <div className="space-y-6">
      <form className="flex flex-wrap items-end gap-4" onSubmit={(e) => e.preventDefault()}>
        <label className="text-sm">
          <span className="block text-xs text-neutral-500">Max units / term</span>
          <input
            type="number"
            min={3}
            max={24}
            value={prefs.maxUnits}
            onChange={(e) => student.setPrefs({ maxUnits: Math.max(3, Number(e.target.value) || 15) })}
            className={`${input} w-20`}
          />
        </label>
        <label className="text-sm">
          <span className="block text-xs text-neutral-500">Starting</span>
          <select
            value={prefs.startSeason}
            onChange={(e) => student.setPrefs({ startSeason: e.target.value as "Fall" | "Spring" })}
            className={input}
          >
            <option>Fall</option>
            <option>Spring</option>
          </select>{" "}
          <input
            type="number"
            value={prefs.startYear}
            onChange={(e) => student.setPrefs({ startYear: Number(e.target.value) || prefs.startYear })}
            className={`${input} w-24`}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={prefs.majorFirst} onChange={(e) => student.setPrefs({ majorFirst: e.target.checked })} />
          Major courses before GE
        </label>
      </form>

      <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
        <div className="text-2xl font-semibold">
          {plan.terms.length} semester{plan.terms.length === 1 ? "" : "s"} to go
        </div>
        <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
          {estimate.units} units remain. At least {estimate.byUnits} semesters at {prefs.maxUnits} units, and your longest
          remaining prerequisite chain is {estimate.chain} course{estimate.chain === 1 ? "" : "s"} long.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {plan.terms.map((t) => (
          <div key={`${t.term.season}-${t.term.year}`} className="rounded-lg border border-neutral-200 dark:border-neutral-800">
            <h3 className="flex justify-between border-b border-neutral-200 px-3 py-2 text-sm font-medium dark:border-neutral-800">
              <span>
                {t.term.season} {t.term.year}
              </span>
              <span className="text-neutral-500">{t.units} units</span>
            </h3>
            <ul className="space-y-1 px-3 py-2 text-sm">
              {t.courses.map((id) => (
                <li key={id} className="flex justify-between gap-2">
                  {isSlotId(id) ? (
                    <span className="text-neutral-600 italic dark:text-neutral-400">{full.get(id)?.title.replace(/\s*\d+(\.\d+)?\s*unit\(s\)\s*$/, "")}</span>
                  ) : (
                    <span>
                      <span className="font-medium">{id}</span>{" "}
                      <span className="text-neutral-500">{catalog.get(id)?.title}</span>
                    </span>
                  )}
                  <span className="shrink-0 text-neutral-500">{full.get(id)?.units ?? 3}</span>
                </li>
              ))}
              {t.courses.length === 0 && <li className="text-neutral-500 italic">Nothing eligible this term</li>}
            </ul>
          </div>
        ))}
      </div>

      {plan.unscheduled.length > 0 && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          <div className="font-medium">Couldn&apos;t schedule</div>
          <ul className="mt-1 list-disc pl-5">
            {plan.unscheduled.map((u) => (
              <li key={u.courseId}>
                {u.courseId}: {u.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-neutral-500">
        Plans assume every course is offered each term and use 3 units for courses not imported yet.
      </p>
    </div>
  );
}
