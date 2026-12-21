import { afterEach, describe, expect, it } from "vitest";
import { findHiddenAnimations, findOffPivot } from "@/registry/ouro/check/animation-check";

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

describe("off-pivot", () => {
  // The poopalz.com wheel before ourostack/poopalz#20: an SVG group turned by a CSS animation with no transform-box,
  // so it turns about the drawing's top left corner and swings off its circle.
  const wheel = (fixed: boolean) =>
    `<style>@keyframes check-spin{to{transform:rotate(360deg)}}.check-wheel{animation:check-spin 4s linear infinite${fixed ? ";transform-box:fill-box;transform-origin:center" : ""}}</style>` +
    `<svg width="200" height="200" viewBox="0 0 200 200"><g id="wheel" class="check-wheel"><circle cx="100" cy="100" r="80" fill="tan"/><path d="M100 20V180M20 100H180" stroke="black"/></g></svg>`;

  it("finds an SVG group turning about the drawing's corner, and puts its time back", () => {
    render(wheel(false));
    const [animation] = document.getAnimations();
    animation!.currentTime = 1234;
    // The first finding on a page starts the page's count of marks.
    delete (window as { __ouroCheckRef?: number }).__ouroCheckRef;
    const issues = findOffPivot();
    expect(issues.map(({ rule, element }) => [rule, element])).toEqual([["off-pivot", "g#wheel"]]);
    expect(issues[0]!.detail).toContain("transform-box: fill-box; transform-origin: center");
    expect(host.querySelector("#wheel")!.getAttribute("data-ouro-check-ref")).toBe(issues[0]!.ref);
    expect(animation!.currentTime).toBe(1234);
  });

  it("finds an HTML element turned by the rotate property about its corner, once", () => {
    render(`<div id="corner" style="width:40px;height:40px;transform-origin:0 0"></div>`);
    const target = host.querySelector<HTMLElement>("#corner")!;
    const spins = [0, 1].map(() => target.animate([{ rotate: "0deg" }, { rotate: "360deg" }], { duration: 1000, iterations: Infinity }));
    expect(findOffPivot()).toMatchObject([{ rule: "off-pivot", element: "div#corner" }]);
    expect(findOffPivot()[0]!.detail).toContain("transform-origin: center");
    for (const spin of spins) spin.cancel();
  });

  it("leaves a spin about the centre, an orbit, a turning parent, a paused or empty spinner and a reasoned allowance alone", () => {
    render(
      wheel(true) +
        `<div class="check-turn"></div>` +
        `<div id="parent" class="check-turn" style="width:60px;height:60px"><i style="display:block;margin-left:50px;width:10px;height:10px"></i></div>` +
        `<div class="check-turn" style="animation-play-state:paused;transform-origin:0 0"></div>` +
        `<div class="check-turn" style="width:0;height:0;transform-origin:0 0"></div>` +
        `<div data-ouro-allow="off-pivot" data-ouro-allow-why="A clock hand turns about its end"><div class="check-turn" style="transform-origin:0 0"></div></div>` +
        `<div id="orbit" style="width:10px;height:10px"></div>` +
        `<div id="glide" style="width:10px;height:10px"></div>`,
    );
    host.querySelector("#orbit")!.animate([{ transform: "rotate(0deg) translateX(40px)" }, { transform: "rotate(360deg) translateX(40px)" }], { duration: 1000, iterations: Infinity });
    host.querySelector("#glide")!.animate([{ rotate: "0deg", translate: "0px" }, { rotate: "90deg", translate: "40px" }], { duration: 1000, iterations: Infinity });
    host.querySelector("#glide")!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 });
    expect(findOffPivot()).toEqual([]);
    const allowed = host.querySelector("[data-ouro-allow]")!;
    allowed.removeAttribute("data-ouro-allow-why");
    expect(findOffPivot()).toMatchObject([{ rule: "off-pivot" }]);
  });
});
