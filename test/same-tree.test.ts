import { describe, expect, it } from "vitest";
import { caseReadings, sameTreeProblems, treeDifferences, type SameTreeCase } from "./fixtures/same-tree/ouro-same-tree.mts";
import core from "./fixtures/same-tree/core.json";
import cases from "./fixtures/same-tree/same-tree.cases.json";

// The same-tree module and its cases are core's, pinned in fixtures/same-tree/core.json. The site's spec
// (site/e2e/same-tree.spec.ts) reads each page's accessibility tree under every setting and compares them with it.

const raw: Record<string, string> = import.meta.glob("/test/fixtures/same-tree/*", { query: "?raw", import: "default", eager: true });

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

describe("same-tree files vendored from core", () => {
  it("are byte for byte the files core.json pins", async () => {
    for (const [path, pin] of Object.entries(core.files)) {
      expect(await sha256(raw[`/${path}`]!), `${path} differs from ${core.coreTag}'s ${pin.from}. Fix: take the release's file, never edit it, and update core.json.`).toBe(pin.sha256);
    }
  });

  it.each((cases.cases as SameTreeCase[]).map((c) => [c.why, c] as const))("%s", (_why, c) => {
    const found = treeDifferences(caseReadings(c));
    expect(found).toEqual(c.differences);
    expect(sameTreeProblems(caseReadings(c)).length === 0).toBe(c.differences.length === 0);
  });
});
