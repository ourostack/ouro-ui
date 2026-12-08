import { afterEach, describe, expect, it } from "vitest";
import { watchSquircleHosts } from "@/registry/ouro/lib/ouro/squircle-size";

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

const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));

describe("watchSquircleHosts", () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => {
    cleanups.splice(0).forEach((cleanup) => cleanup());
    document.body.replaceChildren();
  });

  function setup() {
    const style = document.createElement("style");
    style.textContent = ".sq-host { --sq-clip: shape(from 0 0, close); } .sq-host::before { --sq-clip: none; }";
    document.head.append(style);
    cleanups.push(() => style.remove());
    const errors: string[] = [];
    const onError = (event: ErrorEvent) => errors.push(event.message);
    addEventListener("error", onError);
    cleanups.push(() => removeEventListener("error", onError));
    cleanups.push(watchSquircleHosts());
    return errors;
  }

  it("writes half the shorter side to hosts present and hosts mounted later, without a resize loop", async () => {
    const errors = setup();
    const first = document.createElement("div");
    first.className = "sq-host";
    first.style.cssText = "width:120px;height:24px";
    document.body.append(first);
    const wrapper = document.createElement("div");
    wrapper.innerHTML = '<section><div class="sq-host" style="width:30px;height:90px"></div></section>';
    document.body.append(wrapper);
    await frame();
    expect(first.style.getPropertyValue("--sq-m")).toBe("12px");
    expect(wrapper.querySelector<HTMLElement>(".sq-host")!.style.getPropertyValue("--sq-m")).toBe("15px");
    first.style.height = "40px";
    await frame();
    expect(first.style.getPropertyValue("--sq-m")).toBe("20px");
    expect(errors.filter((message) => message.includes("ResizeObserver loop"))).toEqual([]);
  });

  it("leaves a box that no fallback rule clips alone", async () => {
    setup();
    const plain = document.createElement("div");
    plain.style.cssText = "width:50px;height:20px";
    document.body.append(plain);
    await frame();
    expect(plain.style.getPropertyValue("--sq-m")).toBe("");
  });

  it("finds Ouro's own fallback hosts in the compiled stylesheet", () => {
    const restore = forceSquircleFallback();
    cleanups.push(restore);
    const found = [...document.styleSheets].some((sheet) => {
      const walk = (rules: CSSRuleList): boolean => [...rules].some((rule) => (rule instanceof CSSStyleRule ? rule.style.getPropertyValue("--sq-clip") !== "" : "cssRules" in rule && walk((rule as CSSGroupingRule).cssRules)));
      return walk(sheet.cssRules);
    });
    expect(found).toBe(true);
  });

  it("reads hosts inside grouping rules, skips selectors the engine cannot parse and sheets it cannot read", async () => {
    const unreadable = document.createElement("style");
    unreadable.textContent = ".x { color: red; }";
    document.head.append(unreadable);
    Object.defineProperty(unreadable.sheet!, "cssRules", {
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    const style = document.createElement("style");
    style.textContent = "@media all { .sq-grouped { --sq-clip: shape(from 0 0, close); } } .sq-bad:ouro-not-a-class(x) { --sq-clip: shape(from 0 0, close); }";
    document.head.append(style);
    cleanups.push(() => {
      style.remove();
      unreadable.remove();
    });
    cleanups.push(watchSquircleHosts());
    const host = document.createElement("div");
    host.className = "sq-grouped";
    host.style.cssText = "width:60px;height:30px";
    document.body.append(host);
    await frame();
    expect(host.style.getPropertyValue("--sq-m")).toBe("15px");
  });

  it("ignores mounted nodes while no stylesheet holds a fallback host", async () => {
    cleanups.push(watchSquircleHosts());
    const node = document.createElement("div");
    node.style.cssText = "width:60px;height:30px";
    document.body.append(node);
    await frame();
    expect(node.style.getPropertyValue("--sq-m")).toBe("");
  });
});
