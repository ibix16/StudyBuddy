import "server-only";
import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { memoryStore, type KeyValueStore } from "../../cache";
import { normalizeCourseId, OTHER_KINDS, PrereqExprSchema, type Course, type PrereqExpr } from "../types";

/**
 * LLM fallback for prerequisite prose the deterministic parser flags as not
 * confident (conditionals, placement/AP waivers, mixed and/or). Claude returns
 * a flat node list (structured output); we rebuild the PrereqExpr tree,
 * validate it, reject any course code not present in the source text, and
 * cache by text hash so each distinct prerequisite costs one call.
 */

const MODEL = "claude-opus-5-5";
const CACHE_VERSION = "prereq:v1:";

const NodeSchema = z.object({
  id: z.string(),
  type: z.enum(["course", "and", "or", "other"]),
  /** For course nodes: "SUBJ NUM", e.g. "CS 46B". */
  course: z.string().nullable(),
  minGrade: z.string().nullable(),
  /** For course nodes: may be taken in the same term. */
  concurrent: z.boolean().nullable(),
  /** For other nodes: short description of the condition. */
  text: z.string().nullable(),
  kind: z.enum(OTHER_KINDS).nullable(),
  /** For and / or nodes: ids of child nodes. */
  children: z.array(z.string()),
});

const LlmOutputSchema = z.object({
  /** Id of the root node, or null when the text states no prerequisite. */
  root: z.string().nullable(),
  nodes: z.array(NodeSchema),
});
export type LlmOutput = z.infer<typeof LlmOutputSchema>;
export type LlmNode = z.infer<typeof NodeSchema>;

const SYSTEM_PROMPT = `You convert San José State University course prerequisite text into a logical expression tree.

Return a flat list of nodes plus the id of the root node. Node types:
- "course": a course the student must have completed. Set "course" to the code exactly as "SUBJ NUM" (e.g. "CS 46B", "MATH 30P"). Set "minGrade" if a minimum grade applies to that course (e.g. "C-"). Set "concurrent" to true only if the text allows taking it in the same term.
- "and" / "or": combine child nodes listed in "children".
- "other": a non-course condition. Set "text" to a short description and "kind" to one of:
  - "consent": instructor or department consent
  - "standing": class standing (upper division, junior, senior, graduate)
  - "placement": a placement category or placement assessment score
  - "exam": an external exam score such as AP
  - "major": a restriction to certain majors
  - "condition": anything else, including conditional requirements

Rules:
- Only use course codes that appear in the text. Never invent courses.
- A grade phrase like "each with a grade of C- or better" applies to every course it covers.
- Alternative ways to meet the requirement (including waivers such as "MATH 19 with a grade of C- or better to waive the exam") are branches of an "or".
- "or instructor consent" at the end is an "or" branch of kind "consent" at the top level.
- A conditional requirement that applies only to some students (e.g. "(CS 48 or CS 49J) if CS 46B was not in Java") must not become a required course: represent it as an "other" node of kind "condition" whose text states the condition.
- Major restrictions are "and"-ed with the course requirements.
- Fields that don't apply to a node are null; "children" is empty for course and other nodes.`;

export interface PrereqResolver {
  /** Parses prerequisite text into an expression; null when the text has no prerequisite. */
  resolve(text: string, courseId: string): Promise<PrereqExpr | null>;
}

export class PrereqLlmError extends Error {}

export function createClaudePrereqResolver(
  opts: { client?: Anthropic; cache?: KeyValueStore } = {},
): PrereqResolver {
  const client = opts.client ?? new Anthropic();
  const cache = opts.cache ?? memoryStore();

  return {
    async resolve(text, courseId) {
      const key = CACHE_VERSION + createHash("sha256").update(text).digest("hex");
      const cached = await cache.get(key);
      if (cached !== undefined) return JSON.parse(cached) as PrereqExpr | null;

      const response = await client.beta.messages.parse({
        model: MODEL,
        max_tokens: 16000,
        // Server-side fallback: if a safety classifier declines, the API retries on a fallback model.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium", format: betaZodOutputFormat(LlmOutputSchema) },
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: `Course: ${courseId}\nPrerequisite text:\n${text}` }],
      });

      if (response.stop_reason === "refusal") throw new PrereqLlmError(`Model declined to parse prerequisites for ${courseId}`);
      if (response.stop_reason === "max_tokens") throw new PrereqLlmError(`Output truncated for ${courseId}`);
      if (!response.parsed_output) throw new PrereqLlmError(`No structured output for ${courseId}`);

      const expr = toExpr(response.parsed_output, text);
      await cache.set(key, JSON.stringify(expr));
      return expr;
    },
  };
}

/** Rebuilds and validates the tree; throws if it's malformed or names courses absent from `source`. */
export function toExpr(out: LlmOutput, source: string): PrereqExpr | null {
  if (out.root === null) return null;
  const byId = new Map(out.nodes.map((n) => [n.id, n]));
  const known = new Set(
    [...source.matchAll(/\b([A-Z]{2,6})\s?(\d{1,3}[A-Z]{0,3})\b/g)].map((m) => normalizeCourseId(m[1], m[2])),
  );

  const build = (id: string, path: Set<string>): PrereqExpr => {
    const n = byId.get(id);
    if (!n) throw new PrereqLlmError(`Unknown node id "${id}"`);
    if (path.has(id)) throw new PrereqLlmError(`Cycle at node "${id}"`);
    switch (n.type) {
      case "course": {
        const m = n.course?.match(/^([A-Z]{2,6})\s?(\d{1,3}[A-Z]{0,3})$/i);
        if (!m) throw new PrereqLlmError(`Bad course code "${n.course}"`);
        const course = normalizeCourseId(m[1], m[2]);
        if (!known.has(course)) throw new PrereqLlmError(`"${course}" does not appear in the prerequisite text`);
        return {
          type: "course",
          course,
          ...(n.minGrade ? { minGrade: n.minGrade.toUpperCase() } : {}),
          ...(n.concurrent ? { concurrent: true } : {}),
        };
      }
      case "other":
        return { type: "other", text: n.text ?? "", kind: n.kind ?? "condition" };
      case "and":
      case "or": {
        const next = new Set(path).add(id);
        const of = n.children.map((c) => build(c, next));
        if (of.length === 0) throw new PrereqLlmError(`Empty "${n.type}" node "${id}"`);
        return of.length === 1 ? of[0] : { type: n.type, of };
      }
    }
  };

  return PrereqExprSchema.parse(build(out.root, new Set()));
}

/**
 * Fills in the prerequisite of a course the deterministic parser wasn't sure
 * about. Courses that are already confident (or have no prerequisite text) are
 * returned unchanged.
 */
export async function resolveCoursePrereq(course: Course, resolver: PrereqResolver): Promise<Course> {
  if (course.prereqConfident || !course.prereqText) return course;
  const prereq = await resolver.resolve(course.prereqText, course.id);
  return { ...course, prereq, prereqConfident: true, prereqSource: "llm" };
}
