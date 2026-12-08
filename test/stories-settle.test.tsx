import { afterEach, expect, it } from "vitest";
import { settle } from "./stories.tsx";

let box: HTMLElement | undefined;
afterEach(() => box?.remove());

it("settles a running animation at its end state without waiting out its duration", async () => {
  box = document.createElement("div");
  document.body.append(box);
  box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 8_000, fill: "forwards" });
  const start = performance.now();
  await settle();
  expect(performance.now() - start).toBeLessThan(2_000);
  expect(getComputedStyle(box).opacity).toBe("1");
});
