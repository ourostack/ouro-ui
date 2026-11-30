import { afterEach, describe, expect, it } from "vitest";

// The native bridge a page vendors (:where(*){corner-shape:var(--corner-shape,round)}) must lose to every author rule.
// Unlayered, it beats any @layer rule whatever the specificity; in the lowest layer it beats nothing.

const bridges = [
  { name: "unlayered", css: ":where(*){corner-shape:var(--corner-shape,round)}", layered: false },
  { name: "in the lowest layer", css: "@layer ouro-bridge{:where(*){corner-shape:var(--corner-shape,round)}}", layered: true },
];

afterEach(() => {
  for (const node of document.querySelectorAll("[data-test-bridge]")) node.remove();
});

describe.each(bridges)("a bridge $name", ({ css, layered }) => {
  it("lets a layered author corner-shape through, or shows the rule that loses it", () => {
    const style = document.createElement("style");
    style.dataset.testBridge = "";
    style.textContent = `@layer ouro-bridge, base;${css}@layer base{.x{corner-shape:squircle;border-radius:20px}}`;
    const box = document.createElement("div");
    box.className = "x";
    box.dataset.testBridge = "";
    // The layer is declared first in the page, ahead of the app's own layers, so it ranks lowest.
    document.head.prepend(style);
    document.body.append(box);
    const shape = getComputedStyle(box).getPropertyValue("corner-shape");
    if (layered) expect(shape).toMatch(/^(squircle|superellipse\(2\))$/);
    else expect(shape).toMatch(/^(round|superellipse\(1\))$/);
  });
});
