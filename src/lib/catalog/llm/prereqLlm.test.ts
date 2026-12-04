import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import {
  createClaudePrereqResolver,
  PrereqLlmError,
  resolveCoursePrereq,
  toExpr,
  type LlmNode,
  type LlmOutput,
} from "./prereqLlm";
import type { Course } from "../types";

// No network: a fake client returns canned structured output.
function fakeClient(reply: { stop_reason?: string; parsed_output: unknown }) {
  const parse = vi.fn().mockResolvedValue({ stop_reason: "end_turn", ...reply });
  return { client: { beta: { messages: { parse } } } as unknown as Anthropic, parse };
}

const CS146 =
  "MATH 30, MATH 42, CS 46B, and [(CS 48 or CS 49J) if CS 46B was not in Java], each with a grade of C- or better; " +
  "Computer Science majors only; or instructor consent.";

const node = (id: string, fields: Partial<LlmNode>): LlmNode => ({
  id,
  type: "course",
  course: null,
  minGrade: null,
  concurrent: null,
  text: null,
  kind: null,
  children: [],
  ...fields,
});

const cs146Output: LlmOutput = {
  root: "root",
  nodes: [
    node("root", { type: "or", children: ["req", "consent"] }),
    node("req", { type: "and", children: ["m30", "m42", "cs46b", "java", "major"] }),
    node("m30", { course: "MATH 30", minGrade: "C-" }),
    node("m42", { course: "MATH 42", minGrade: "C-" }),
    node("cs46b", { course: "CS 46B", minGrade: "C-" }),
    node("java", { type: "other", text: "CS 48 or CS 49J if CS 46B was not in Java", kind: "condition" }),
    node("major", { type: "other", text: "Computer Science majors only", kind: "major" }),
    node("consent", { type: "other", text: "Instructor consent", kind: "consent" }),
  ],
};

describe("toExpr", () => {
  it("rebuilds the tree from flat nodes", () => {
    expect(toExpr(cs146Output, CS146)).toEqual({
      type: "or",
      of: [
        {
          type: "and",
          of: [
            { type: "course", course: "MATH 30", minGrade: "C-" },
            { type: "course", course: "MATH 42", minGrade: "C-" },
            { type: "course", course: "CS 46B", minGrade: "C-" },
            { type: "other", text: "CS 48 or CS 49J if CS 46B was not in Java", kind: "condition" },
            { type: "other", text: "Computer Science majors only", kind: "major" },
          ],
        },
        { type: "other", text: "Instructor consent", kind: "consent" },
      ],
    });
  });

  it("returns null when there is no prerequisite", () => {
    expect(toExpr({ root: null, nodes: [] }, "None")).toBeNull();
  });

  it("rejects course codes that aren't in the source text", () => {
    const out: LlmOutput = { root: "a", nodes: [node("a", { course: "CS 999" })] };
    expect(() => toExpr(out, CS146)).toThrow(/CS 999/);
  });

  it("rejects dangling ids and cycles", () => {
    expect(() => toExpr({ root: "a", nodes: [node("a", { type: "and", children: ["b"] })] }, CS146)).toThrow(PrereqLlmError);
    const cyc: LlmOutput = { root: "a", nodes: [node("a", { type: "or", children: ["b", "a"] }), node("b", { course: "CS 46B" })] };
    expect(() => toExpr(cyc, CS146)).toThrow(/Cycle/);
  });
});

describe("createClaudePrereqResolver", () => {
  it("calls Claude once per distinct text and caches the result", async () => {
    const { client, parse } = fakeClient({ parsed_output: cs146Output });
    const resolver = createClaudePrereqResolver({ client });
    const a = await resolver.resolve(CS146, "CS 146");
    const b = await resolver.resolve(CS146, "CS 146");
    expect(a).toEqual(b);
    expect(parse).toHaveBeenCalledTimes(1);
    const params = parse.mock.calls[0][0];
    expect(params.model).toBe("claude-opus-5-5");
    expect(params.fallbacks).toBe("default");
    expect(params.messages[0].content).toContain(CS146);
  });

  it("surfaces refusals and truncation as errors", async () => {
    for (const stop_reason of ["refusal", "max_tokens"]) {
      const { client } = fakeClient({ stop_reason, parsed_output: null });
      await expect(createClaudePrereqResolver({ client }).resolve(CS146, "CS 146")).rejects.toThrow(PrereqLlmError);
    }
  });
});

describe("resolveCoursePrereq", () => {
  const base: Course = {
    id: "CS 146",
    subject: "CS",
    number: "146",
    title: "Data Structures and Algorithms",
    units: 3,
    prereqText: CS146,
    prereq: null,
    prereqConfident: false,
    linkedCourses: [],
  };

  it("fills in low-confidence prerequisites and marks the source", async () => {
    const { client } = fakeClient({ parsed_output: cs146Output });
    const c = await resolveCoursePrereq(base, createClaudePrereqResolver({ client }));
    expect(c).toMatchObject({ prereqConfident: true, prereqSource: "llm" });
    expect(c.prereq?.type).toBe("or");
  });

  it("leaves confident courses alone", async () => {
    const { client, parse } = fakeClient({ parsed_output: cs146Output });
    const c = { ...base, prereqConfident: true };
    expect(await resolveCoursePrereq(c, createClaudePrereqResolver({ client }))).toBe(c);
    expect(parse).not.toHaveBeenCalled();
  });
});
