import type { Catalog, CourseId, PrereqExpr } from "../catalog/types";

export interface GraphNode {
  id: string;
  kind: "course" | "or";
  courseId?: CourseId;
}

export interface GraphEdge {
  from: string;
  to: string;
  minGrade?: string;
}

export interface PrereqGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/**
 * Builds the prerequisite DAG for `roots` and everything they transitively
 * require. Edges point prerequisite -> course. An OR inside a prerequisite
 * becomes a junction node so the UI can show "one of these".
 */
export function buildPrereqGraph(roots: CourseId[], catalog: Catalog): PrereqGraph {
  const nodes = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  const seen = new Set<CourseId>();
  let orCount = 0;

  const addCourse = (id: CourseId) => {
    if (!nodes.has(id)) nodes.set(id, { id, kind: "course", courseId: id });
  };

  const link = (expr: PrereqExpr, target: string) => {
    switch (expr.type) {
      case "course":
        addCourse(expr.course);
        edges.push({ from: expr.course, to: target, minGrade: expr.minGrade });
        visit(expr.course);
        break;
      case "and":
        expr.of.forEach((e) => link(e, target));
        break;
      case "or": {
        const courseBranches = expr.of.filter((e) => e.type !== "other");
        if (courseBranches.length === 1) return link(courseBranches[0], target);
        if (courseBranches.length === 0) return;
        const id = `or:${target}:${orCount++}`;
        nodes.set(id, { id, kind: "or" });
        edges.push({ from: id, to: target });
        courseBranches.forEach((e) => link(e, id));
        break;
      }
      case "other":
        break;
    }
  };

  const visit = (id: CourseId) => {
    if (seen.has(id)) return;
    seen.add(id);
    addCourse(id);
    const prereq = catalog.get(id)?.prereq;
    if (prereq) link(prereq, id);
  };

  roots.forEach(visit);
  return { nodes: [...nodes.values()], edges };
}

/** Returns one cycle (as node ids) if the graph has any; catalog data errors show up here. */
export function findCycle(graph: PrereqGraph): string[] | null {
  const out = new Map<string, string[]>();
  for (const e of graph.edges) out.set(e.from, [...(out.get(e.from) ?? []), e.to]);
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];

  const dfs = (n: string): string[] | null => {
    state.set(n, 1);
    stack.push(n);
    for (const m of out.get(n) ?? []) {
      if (state.get(m) === 1) return [...stack.slice(stack.indexOf(m)), m];
      if (!state.has(m)) {
        const c = dfs(m);
        if (c) return c;
      }
    }
    stack.pop();
    state.set(n, 2);
    return null;
  };

  for (const n of graph.nodes) if (!state.has(n.id)) {
    const c = dfs(n.id);
    if (c) return c;
  }
  return null;
}
