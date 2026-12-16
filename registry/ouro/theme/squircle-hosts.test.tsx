import { afterEach, describe, expect, it } from "vitest";

function forceSquircleFallback(): () => void {
  const styles = [...document.querySelectorAll("style")]
    .map((element) => ({ element, text: element.textContent ?? "" }))
    .filter(({ text }) => /\(corner-shape:\s*squircle\)/.test(text));
  if (styles.length === 0) throw new Error("The compiled squircle fallback stylesheet is missing.");
  for (const { element, text } of styles) element.textContent = text.replace(/\(corner-shape:\s*squircle\)/g, "(ouro-native-corner-shape: squircle)");
  const override = document.createElement("style");
  override.textContent = "*, *::before, *::after { corner-shape: round !important; }";
  document.head.append(override);
  return () => {
    override.remove();
    for (const { element, text } of styles) element.textContent = text;
  };
}

describe("the compiled squircle fallback", () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()));

  it("finds Ouro's own fallback hosts in the compiled stylesheet", () => {
    const restore = forceSquircleFallback();
    cleanups.push(restore);
    expect(getComputedStyle(document.documentElement).getPropertyValue("--sq-hosts").trim()).not.toBe("");
  });

  it("lists hosts as one selector the browser can query, so the runtime finds them", () => {
    cleanups.push(forceSquircleFallback());
    const listed = getComputedStyle(document.documentElement).getPropertyValue("--sq-hosts");
    expect(() => document.querySelectorAll(listed)).not.toThrow();
    const host = document.createElement("div");
    host.className = "rounded-ouro-control";
    document.body.append(host);
    cleanups.push(() => host.remove());
    expect(host.matches(listed)).toBe(true);
  });
});
