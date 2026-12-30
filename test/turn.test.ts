import { describe, expect, it } from "vitest";
import { TURN, turnCaseDifferences, type TurnCase, type TurnCases } from "./fixtures/turn/ouro-turn.mts";
import * as runtimeTurn from "@/registry/ouro/lib/ouro/turn";
import core from "./fixtures/turn/core.json";
import cases from "./fixtures/turn/turn.cases.json";

const raw: Record<string, string> = import.meta.glob("/test/fixtures/turn/*", {
  query: "?raw",
  import: "default",
  eager: true,
});

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function runRuntimeCase({ do: what, with: given }: Pick<TurnCase, "do" | "with">): Record<string, number> {
  const n = (name: string) => given[name] as number;
  switch (what) {
    case "place":
      return runtimeTurn.place(n("index"), n("count"));
    case "angleOf":
      return { angle: runtimeTurn.angleOf(n("x"), n("y")) };
    case "onTop":
      return { index: runtimeTurn.onTop(n("rotation"), n("count")) };
    case "under":
      return { index: runtimeTurn.under(n("angle"), n("rotation"), n("count")) };
    case "stopFor":
      return { rotation: runtimeTurn.stopFor(n("index"), n("rotation"), n("count")) };
    case "drag": {
      const [[at, angle], ...moves] = given["finger"] as [[number, number], ...[number, number][]];
      let turning = runtimeTurn.grab(n("rotation"), angle, at);
      for (const [when, where] of moves) turning = runtimeTurn.follow(turning, where, when);
      const { rest, stopsAt, coastFor } = runtimeTurn.release(turning, n("lifts"), n("count"), given["reduced"] === true);
      return { rotation: turning.rotation, speed: turning.speed, coastFor, stopsAt, rest, index: runtimeTurn.onTop(rest, n("count")) };
    }
  }
}

function runtimeCaseDifferences(turnCase: TurnCase, tolerance: number): string[] {
  const got = runRuntimeCase(turnCase);
  return [...new Set([...Object.keys(turnCase.expect), ...Object.keys(got)])]
    .filter((name) => !(Math.abs((got[name] ?? NaN) - (turnCase.expect[name] ?? NaN)) <= tolerance))
    .map((name) => `${name}: ${got[name]} where the case says ${turnCase.expect[name]}`);
}

describe("Turn files vendored from core", () => {
  it("are byte for byte the files core.json pins", async () => {
    for (const [path, pin] of Object.entries(core.files)) {
      expect(await sha256(raw[`/${path}`]!), `${path} differs from ${core.coreTag}'s ${pin.from}. Fix: take the release's file, never edit it, and update core.json.`).toBe(pin.sha256);
    }
  });

  it("give the component's own copy of the rule its settings", () => {
    expect(runtimeTurn.TURN).toEqual(TURN);
  });

  it.each((cases as TurnCases).cases.map((turnCase) => [turnCase.why, turnCase] as const))("%s", (_why, turnCase) => {
    expect(turnCaseDifferences(turnCase, (cases as TurnCases).tolerance)).toEqual([]);
    expect(runtimeCaseDifferences(turnCase, (cases as TurnCases).tolerance)).toEqual([]);
  });
});
