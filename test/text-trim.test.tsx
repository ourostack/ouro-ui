import { afterEach, describe, expect, it } from "vitest";

// ouro-base trims a field's text to its cap height in its own cascade layer, whichever face the app chose,
// and an app's rule outside every layer still wins. Repository-only: it spans the theme and the Input.

const nodes: Element[] = [];

afterEach(() => {
  for (const node of nodes.splice(0)) node.remove();
});

function field(attributes: Record<string, string> = {}): HTMLInputElement {
  const input = document.createElement("input");
  input.dataset.ouroPart = "input";
  for (const [name, value] of Object.entries(attributes)) input.setAttribute(name, value);
  document.body.append(input);
  nodes.push(input);
  return input;
}

function trimOf(element: Element): string {
  const style = getComputedStyle(element) as CSSStyleDeclaration & { textBoxTrim?: string };
  return style.getPropertyValue("text-box-trim") || style.textBoxTrim || "";
}

describe.skipIf(!CSS.supports("text-box", "trim-both cap alphabetic"))("a field's text trim", () => {
  it("holds for any face, because it does not depend on Ouro Text being listed first", () => {
    for (const family of ["Georgia, serif", "monospace", '"Ouro Text", system-ui']) {
      const input = field({ style: `font-family: ${family}` });
      expect(trimOf(input), family).toBe("trim-both");
    }
  });

  it("loses to an app rule outside every layer, whatever its specificity", () => {
    const style = document.createElement("style");
    style.textContent = "input{text-box:normal}";
    document.head.append(style);
    nodes.push(style);
    expect(trimOf(field())).toBe("none");
  });
});
