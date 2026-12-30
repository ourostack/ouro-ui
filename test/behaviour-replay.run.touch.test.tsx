import { describe, expect, it } from "vitest";
import { needsFinger, replay, type Spec } from "./behaviour-replay-run";
import sheetSpec from "./fixtures/behaviour/sheet.spec.json";

// Runs in the `touch` project: core's Sheet cases that need a finger, with real touch input.

const spec = sheetSpec as unknown as Spec;
const byFinger = spec.behaviour.filter(needsFinger);

describe("behaviour sheet by touch", () => {
  it.each(byFinger.map((c) => [c.id, c] as const))("%s", async (_id, behaviour) => {
    await replay("sheet", spec, behaviour);
  });

  it("replays core's shared drag", () => {
    expect(byFinger.map((c) => c.id)).toEqual(["drag-scrollable-body-closes-it"]);
  });
});
