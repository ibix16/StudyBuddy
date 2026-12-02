"use client";

import dagre from "@dagrejs/dagre";
import { Background, Controls, ReactFlow, type Edge, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useMemo } from "react";
import type { Catalog, Program, StudentCourse } from "@/lib/catalog/types";
import { buildPrereqGraph } from "@/lib/engine/graph";
import { courseStatus, takenMap, type CourseStatus } from "@/lib/engine/status";

const W = 120;
const H = 44;

const FILL: Record<CourseStatus, { bg: string; border: string; text: string }> = {
  completed: { bg: "#dcfce7", border: "#16a34a", text: "#14532d" },
  inProgress: { bg: "#dbeafe", border: "#2563eb", text: "#1e3a8a" },
  planned: { bg: "#ede9fe", border: "#7c3aed", text: "#4c1d95" },
  available: { bg: "#ffffff", border: "#737373", text: "#171717" },
  blocked: { bg: "#fee2e2", border: "#dc2626", text: "#7f1d1d" },
};

/** Prerequisite DAG for the program's courses, laid out top-down with dagre. */
export function PrereqGraphView({ program, catalog, courses }: { program: Program; catalog: Catalog; courses: StudentCourse[] }) {
  const { nodes, edges } = useMemo(() => {
    // Roots: required courses, plus the option the student took (or the first) for choices.
    const taken = new Set(courses.map((c) => c.courseId));
    const roots = program.groups.flatMap((g) => {
      if (g.kind === "allOf") return g.courses;
      if (g.kind === "oneOf") return g.options.find((o) => o.some((id) => taken.has(id))) ?? g.options[0];
      return [];
    });
    const graph = buildPrereqGraph(roots, catalog);
    const tm = takenMap(courses);

    const g = new dagre.graphlib.Graph();
    g.setGraph({ rankdir: "TB", nodesep: 24, ranksep: 56 });
    g.setDefaultEdgeLabel(() => ({}));
    for (const n of graph.nodes) g.setNode(n.id, n.kind === "or" ? { width: 36, height: 24 } : { width: W, height: H });
    for (const e of graph.edges) g.setEdge(e.from, e.to);
    dagre.layout(g);

    const nodes: Node[] = graph.nodes.map((n) => {
      const p = g.node(n.id);
      if (n.kind === "or") {
        return {
          id: n.id,
          position: { x: p.x - 18, y: p.y - 12 },
          data: { label: "or" },
          style: { width: 36, height: 24, padding: 0, fontSize: 11, borderRadius: 12, display: "grid", placeItems: "center" },
        };
      }
      const status = courseStatus(n.courseId!, catalog, courses, tm).status;
      const c = FILL[status];
      const known = catalog.has(n.courseId!);
      return {
        id: n.id,
        position: { x: p.x - W / 2, y: p.y - H / 2 },
        data: { label: n.courseId },
        style: {
          width: W,
          height: H,
          background: c.bg,
          color: c.text,
          border: `1.5px ${known ? "solid" : "dashed"} ${c.border}`,
          borderRadius: 8,
          fontWeight: 600,
          fontSize: 13,
          display: "grid",
          placeItems: "center",
        },
      };
    });
    const edges: Edge[] = graph.edges.map((e, i) => ({
      id: `e${i}`,
      source: e.from,
      target: e.to,
      label: e.minGrade ? `≥${e.minGrade}` : undefined,
      style: { stroke: "#a3a3a3" },
    }));
    return { nodes, edges };
  }, [program, catalog, courses]);

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-3 text-xs">
        {(Object.keys(FILL) as CourseStatus[]).map((s) => (
          <span key={s} className="flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded" style={{ background: FILL[s].bg, border: `1.5px solid ${FILL[s].border}` }} />
            {{ completed: "Completed", inProgress: "In progress", planned: "Planned", available: "Can take", blocked: "Blocked" }[s]}
          </span>
        ))}
        <span className="text-neutral-500">Dashed = course page not imported (prerequisites unknown)</span>
      </div>
      <div className="h-[70vh] rounded-lg border border-neutral-200 dark:border-neutral-800">
        <ReactFlow nodes={nodes} edges={edges} fitView minZoom={0.1} colorMode="system" nodesDraggable={false} nodesConnectable={false} proOptions={{ hideAttribution: true }}>
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    </div>
  );
}
