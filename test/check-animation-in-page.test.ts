import { afterEach, describe, expect, it } from "vitest";
import { findHiddenAnimations } from "@/registry/ouro/check/animation-check";

let host: HTMLDivElement;
afterEach(() => host?.remove());

function render(html: string): void {
  host = document.createElement("div");
  host.innerHTML = `<style>@keyframes check-turn{to{transform:rotate(360deg)}}.check-turn{display:block;width:20px;height:20px;animation:check-turn 1s linear infinite}</style>${html}`;
  document.body.append(host);
}

describe("hidden-animation", () => {
  it("finds invisible running infinite animations, once per target", async () => {
    render(`
      <div style="opacity:0"><div id="transparent" class="check-turn" style="animation-name:check-turn,check-turn"></div></div>
      <div style="visibility:hidden"><div id="invisible" class="check-turn"></div></div>
      <div id="empty" class="check-turn" style="width:0;height:0"></div>
      <svg id="empty-svg" class="check-turn" style="width:0;height:0"></svg>
    `);
    await new Promise<void>((done) => requestAnimationFrame(() => done()));
    const issues = findHiddenAnimations();
    expect(issues.map(({ rule, element }) => [rule, element])).toEqual([
      ["hidden-animation", "div#transparent"],
      ["hidden-animation", "div#invisible"],
      ["hidden-animation", "div#empty"],
      ["hidden-animation", "svg#empty-svg"],
    ]);
    expect(new Set(issues.map(({ ref }) => ref)).size).toBe(4);
    expect(host.querySelector("#transparent")!.getAttribute("data-ouro-check-ref")).toContain(issues[0]!.ref);
    expect(issues[0]!.detail).toContain("animation-play-state: paused");
  });

  it("leaves shown, finite, paused, absent and reasoned allowances alone", () => {
    render(`
      <div class="check-turn"></div>
      <div inert><div class="check-turn"></div></div>
      <details><summary><span class="check-turn"></span></summary></details>
      <div style="visibility:hidden"><div class="check-turn" style="visibility:visible"></div></div>
      <div style="opacity:0">
        <div class="check-turn" style="animation-iteration-count:1"></div>
        <div class="check-turn" style="animation-play-state:paused"></div>
        <div class="check-turn" style="display:none"></div>
        <div class="check-turn" data-ouro-allow="hidden-animation" data-ouro-allow-why="A test of a hidden animation"></div>
        <div data-ouro-allow="all" data-ouro-allow-why="A test fixture"><div class="check-turn"></div></div>
      </div>
    `);
    expect(findHiddenAnimations()).toEqual([]);
    const allowed = host.querySelector("[data-ouro-allow]")!;
    allowed.removeAttribute("data-ouro-allow-why");
    expect(findHiddenAnimations()).toMatchObject([{ rule: "hidden-animation" }]);
  });

  it("finds Web Animations too and stops reporting as soon as they pause or become visible", () => {
    render(`<div id="scripted" style="opacity:0;width:20px;height:20px"></div>`);
    const target = host.querySelector<HTMLElement>("#scripted")!;
    const animation = target.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], { duration: 1000, iterations: Infinity });
    expect(findHiddenAnimations()).toMatchObject([{ element: "div#scripted" }]);
    animation.pause();
    expect(findHiddenAnimations()).toEqual([]);
    animation.play();
    target.style.opacity = "1";
    expect(findHiddenAnimations()).toEqual([]);
    animation.cancel();
  });

  it("names anonymous targets with distinct selectors", () => {
    render('<div style="opacity:0"><div class="check-turn"></div><div class="check-turn"></div></div>');
    const issues = findHiddenAnimations();
    expect(issues).toHaveLength(2);
    expect(issues[0]!.element).toMatch(/ > div:nth-child\(1\)$/);
    expect(issues[1]!.element).toMatch(/ > div:nth-child\(2\)$/);
    for (const { element } of issues) expect(document.querySelector(element)).not.toBeNull();
  });
});
