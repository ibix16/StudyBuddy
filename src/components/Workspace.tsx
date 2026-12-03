// this file is the container of the 3 tabs 
// responsible for preparing catalog data 
//  used by the 3 tabs : Progress , Plan, Prereqs 

"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { ProgramBundle } from "@/lib/catalog/importService";
import type { Catalog } from "@/lib/catalog/types";
import { classifyProgram } from "@/lib/engine/status";
import { useStudentState } from "@/lib/student/useStudentState";
import { PlanView } from "./PlanView";
import { PrereqGraphView } from "./PrereqGraphView";
import { ProgressView } from "./ProgressView";

// define tab titles as constants 
const TABS = ["Progress", "Prerequisites", "Plan"] as const;
type Tab = (typeof TABS)[number];


// workspace function
// container for the 3 tabs + options to return to landing page or visit official sjsu catalog
export function Workspace({ bundle, initialTab }: { bundle: ProgramBundle; initialTab?: string }) {

  const { roadmap, program } = bundle;
  const [tab, setTab] = useState<Tab>(() => TABS.find((t) => t.toLowerCase() === initialTab?.toLowerCase()) ?? "Progress");

  // useStudentState(program.id) fetches student's entries
  const student = useStudentState(program.id);

  // builds a catalog Map from bundle.courses.map
  const catalog: Catalog = useMemo(() => new Map(bundle.courses.map((c) => [c.id, c])), [bundle.courses]);
  
  // classifyProgram() is called --> builds "groups" displayed on "Progress" tab
  const groups = useMemo(
    () => classifyProgram(program, catalog, student.state.courses),
    [program, catalog, student.state.courses],
  );

  const required = groups.filter((g) => g.group.kind !== "unparsed");
  const done = required.filter((g) => g.satisfied).length;

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <Link href="/" className="text-sm text-neutral-500 hover:underline">
        Back to all programs
      </Link>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{program.name}</h1>
          <p className="text-sm text-neutral-500">
            {roadmap.catalogYear} roadmap |{" "}
            <a href={roadmap.sourceUrl} target="_blank" rel="noreferrer" className="underline">
              official page
            </a>
          </p>
        </div>
        <div className="text-right">
          <div className="text-2xl font-semibold tabular-nums">
            {done}/{required.length}
          </div>
          <div className="text-xs text-neutral-500">requirements met</div>
        </div>
      </div>

      {bundle.missingCodes.length > 0 && (
        <p className="mt-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
          {bundle.missingCodes.length} course page{bundle.missingCodes.length === 1 ? " hasn't" : "s haven't"} been imported, so
          their prerequisites are unknown: {bundle.missingCodes.slice(0, 8).join(", ")}
          {bundle.missingCodes.length > 8 ? "..." : ""}. Run the importer extension on the program page to fetch them.
        </p>
      )}

      <nav className="mt-6 flex gap-1 border-b border-neutral-200 dark:border-neutral-800" role="tablist">
        {TABS.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${
              tab === t
                ? "border-blue-600 text-blue-700 dark:text-blue-400"
                : "border-transparent text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
            }`}
          >
            {t}
          </button>
        ))}
      </nav>

      <div className="mt-6">
        {tab === "Progress" && <ProgressView roadmap={roadmap} groups={groups} student={student} />}
        {tab === "Prerequisites" && <PrereqGraphView program={program} catalog={catalog} courses={student.state.courses} />}
        {tab === "Plan" && <PlanView program={program} catalog={catalog} groups={groups} student={student} />}
      </div>

      <div className="mt-10 flex justify-between text-xs text-neutral-500">
        <span>Advising aid only. Confirm with an SJSU advisor and your official degree audit.</span>
        <button onClick={() => confirm("Clear all your entries for this program?") && student.reset()} className="underline">
          Reset my entries
        </button>
      </div>
    </main>
  );
}
