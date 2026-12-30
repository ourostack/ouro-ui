import { describe, it } from "vitest";
import { needsFinger, replay, type Spec } from "./behaviour-replay-run";
import buttonSpec from "./fixtures/behaviour/button.spec.json";
import dialogSpec from "./fixtures/behaviour/dialog.spec.json";
import selectSpec from "./fixtures/behaviour/select.spec.json";
import sheetSpec from "./fixtures/behaviour/sheet.spec.json";
import switchSpec from "./fixtures/behaviour/switch.spec.json";

// Core's behaviour cases, replayed against Ouro HX for web. A case with a drag runs in behaviour-replay.run.touch.test.tsx.

const specs: Array<[string, Spec]> = [
  ["button", buttonSpec as unknown as Spec],
  ["switch", switchSpec as unknown as Spec],
  ["select", selectSpec as unknown as Spec],
  ["dialog", dialogSpec as unknown as Spec],
  ["sheet", sheetSpec as unknown as Spec],
];

describe.each(specs)("behaviour %s", (specName, spec) => {
  it.each(spec.behaviour.filter((c) => !needsFinger(c)).map((c) => [c.id, c] as const))("%s", async (_id, behaviour) => {
    await replay(specName, spec, behaviour);
  });
});
