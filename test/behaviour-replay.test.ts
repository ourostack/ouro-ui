import { describe, expect, it } from "vitest";
import { replayDifferences, replayLine, replayProblems, type BehaviourCase, type ReplayDifference, type StepObservation } from "./fixtures/behaviour/ouro-replay.mts";
import core from "./fixtures/behaviour/core.json";
import vector from "./fixtures/behaviour/replay.cases.json";

// The comparison and its cases are core's, pinned in fixtures/behaviour/core.json.

const raw: Record<string, string> = import.meta.glob("/test/fixtures/behaviour/*", { query: "?raw", import: "default", eager: true });

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

interface VectorCase {
  why: string;
  steps: BehaviourCase["steps"];
  observed: StepObservation[];
  differences: ReplayDifference[];
}

describe("behaviour files vendored from core", () => {
  it("are byte for byte the files core.json pins", async () => {
    for (const [path, pin] of Object.entries(core.files)) {
      expect(await sha256(raw[`/${path}`]!), `${path} differs from ${core.coreTag}'s ${pin.from}. Fix: take the release's file, never edit it, and update core.json.`).toBe(pin.sha256);
    }
  });

  it.each((vector.cases as unknown as VectorCase[]).map((c) => [c.why, c] as const))("%s", (_why, c) => {
    expect(replayDifferences(c, c.observed)).toEqual(c.differences);
    const problems = replayProblems(c, c.observed);
    expect(problems).toHaveLength(c.differences.length);
    expect(replayLine("switch", "x", problems).startsWith(c.differences.length ? "behaviour switch/x: FAIL: " : "behaviour switch/x: pass")).toBe(true);
  });
});
