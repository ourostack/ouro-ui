import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { describe, expect, it } from "vitest";
import { ignoreHeldEnter } from "@/registry/ouro/lib/ouro/held-enter";

/** Hands a key to the guard: what it answered, and whether the key can still click. */
function press(key: string, repeat: boolean) {
  const event = new KeyboardEvent("keydown", { key, repeat, cancelable: true });
  const ignored = ignoreHeldEnter(event as unknown as ReactKeyboardEvent<HTMLElement>);
  return { ignored, clicks: !event.defaultPrevented };
}

describe("ignoreHeldEnter", () => {
  it("stops an Enter that repeats, and lets a fresh one and every other held key through", () => {
    expect(press("Enter", true)).toEqual({ ignored: true, clicks: false });
    for (const [key, repeat] of [["Enter", false], [" ", true], ["ArrowDown", true]] as const) {
      expect([key, press(key, repeat)]).toEqual([key, { ignored: false, clicks: true }]);
    }
  });
});
