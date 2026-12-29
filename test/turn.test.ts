import { describe, expect, it } from "vitest";
import { turnCaseDifferences, type TurnCase, type TurnCases } from "@/registry/ouro/lib/ouro/turn.mts";
import core from "./fixtures/turn/core.json";
import cases from "./fixtures/turn/turn.cases.json";

const raw: Record<string, string> = import.meta.glob(["/test/fixtures/turn/*", "/registry/ouro/lib/ouro/turn.mts"], {
  query: "?raw",
  import: "default",
  eager: true,
});

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

describe("Turn files vendored from core", () => {
  it("are byte for byte the files core.json pins", async () => {
    for (const [path, pin] of Object.entries(core.files)) {
      expect(await sha256(raw[`/${path}`]!), `${path} differs from ${core.coreTag}'s ${pin.from}. Fix: take the release's file, never edit it, and update core.json.`).toBe(pin.sha256);
    }
  });

  it.each((cases as TurnCases).cases.map((turnCase) => [turnCase.why, turnCase] as const))("%s", (_why, turnCase) => {
    expect(turnCaseDifferences(turnCase, (cases as TurnCases).tolerance)).toEqual([]);
  });
});
