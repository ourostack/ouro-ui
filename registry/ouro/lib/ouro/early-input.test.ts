import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, useState, type ChangeEvent, type FormEvent } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { EARLY_ANSWER, EARLY_CONTROLS, EARLY_FIELDS, EARLY_PATIENCE, EARLY_POINTS, EARLY_SCOPE, keepEarlyInput, earlyInputScript, type EarlyInputOptions, type EarlyInputWindow } from "./early-input";

const roots: HTMLElement[] = [];
const cleanups: Array<() => void> = [];
const inputSource: { toString(): string } = keepEarlyInput;

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  for (const root of roots.splice(0)) root.remove();
  vi.restoreAllMocks();
});

function page(html: string, scope = EARLY_SCOPE, mode: "last" | "fifo" = "fifo", options: EarlyInputOptions = {}, reduced: boolean | null = true) {
  const host = document.createElement("div");
  host.innerHTML = scope === "#root" ? `<div id="root">${html}</div>` : html;
  document.body.append(host);
  roots.push(host);
  const heard: string[] = [];
  for (const node of host.querySelectorAll<HTMLElement>("[data-name]")) {
    node.addEventListener("click", () => heard.push(node.dataset.name!));
  }
  const window = { document: host, ...(reduced === null ? {} : { matchMedia: (query: string) => ({ matches: reduced && query === "(prefers-reduced-motion: reduce)" }) }) } as unknown as EarlyInputWindow;
  cleanups.push(keepEarlyInput(window, EARLY_CONTROLS, EARLY_POINTS, EARLY_FIELDS, scope, EARLY_PATIENCE, EARLY_ANSWER, {
    mode,
    ...options,
  }));
  return { window, heard, host };
}

const hydrate = <T extends Element>(node: T): T => Object.assign(node, { "__reactFiber$test": {} });
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
const frames = async (count = 8) => {
  for (let index = 0; index < count; index += 1) await nextFrame();
};

function heldClock() {
  let now = Date.now();
  let frameId = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const timers = new Map<Parameters<typeof clearTimeout>[0], { at: number; work: () => void }>();
  const nativeSet = globalThis.setTimeout;
  const nativeClear = globalThis.clearTimeout;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const set = vi.spyOn(globalThis, "setTimeout").mockImplementation((work, delay = 0, ...args) => {
    if (typeof work !== "function") throw new Error("The held clock requires function timers");
    const id = nativeSet(() => {}, 0);
    nativeClear(id);
    timers.set(id, { at: now + Number(delay), work: () => work(...args) });
    return id;
  });
  const clear = vi.spyOn(globalThis, "clearTimeout").mockImplementation((id) => {
    timers.delete(id);
    nativeClear(id);
  });
  const request = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((work) => {
    frames.set(++frameId, work);
    return frameId;
  });
  const cancel = vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((id) => { frames.delete(id); });
  return {
    set, clear, request, cancel, timers, frames,
    get now() { return now; },
    frame() {
      const work = [...frames.values()];
      frames.clear();
      for (const callback of work) callback(now);
    },
    advance(ms: number) {
      const until = now + ms;
      let count = 0;
      for (;;) {
        const next = [...timers].filter(([, timer]) => timer.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        if (++count > 1000) throw new Error("The held clock exceeded its task bound");
        timers.delete(next[0]);
        now = next[1].at;
        next[1].work();
      }
      now = until;
    },
    drain(window: EarlyInputWindow) {
      for (let count = 0; count < 12 && (window.__ouroEarlyInput || frames.size); count++) {
        this.frame();
        this.advance(0);
      }
      expect(window.__ouroEarlyInput).toBe(0);
      expect(frames.size).toBe(0);
    },
  };
}

function pointer(control: HTMLElement, type: string, id: number, x: number, y: number, at: number) {
  const event = new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: id, pointerType: "touch", clientX: x, clientY: y, buttons: type === "pointerup" ? 0 : 1 });
  Object.defineProperty(event, "timeStamp", { value: at });
  control.dispatchEvent(event);
  return event;
}

describe("early-input", () => {
  it.each([true, false, null])("acknowledges a press without changing server attributes with reduced motion %s", (reduced) => {
    const { host, window } = page('<button>Press</button><div data-ouro-slider-control></div>', "#root", "fifo", {}, reduced);
    const button = host.querySelector("button")!;
    const markup = button.outerHTML;
    button.click();
    expect(button.outerHTML).toBe(markup);
    expect(getComputedStyle(button).opacity).toBe("0.8");
    const effect = button.getAnimations()[0]!.effect as KeyframeEffect;
    expect(effect.getTiming().fill).toBe("both");
    expect(effect.getTiming().duration).toBe(EARLY_PATIENCE);
    for (const frame of effect.getKeyframes()) {
      expect(frame.opacity).toBe("0.8");
      if (reduced === true) expect(frame.scale).toBeUndefined();
      else expect(frame.scale).toContain("--ouro-press-scale");
    }
    const slider = host.querySelector<HTMLElement>("[data-ouro-slider-control]")!;
    pointer(slider, "pointerdown", 7, 10, 20, 0);
    expect(button.getAnimations()).toHaveLength(0);
    expect((slider.getAnimations()[0]!.effect as KeyframeEffect).getKeyframes().every((frame) => frame.scale === undefined)).toBe(true);
    window.__ouroEarlyStop!();
    expect(slider.getAnimations()).toHaveLength(0);
  });

  it("leaves the default native choice untouched until replay and releases every capture listener on stop", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<input type="checkbox"/><button data-name="after">After</button>');
    const box = host.querySelector("input")!;
    box.click();
    expect(box.checked).toBe(false);
    window.__ouroEarlyStop!();
    host.querySelector("button")!.click();
    expect(heard).toEqual(["after"]);
    expect(window.__ouroEarlyInput).toBe(0);
    expect(window.__ouroEarlyStop).toBeUndefined();
    expect(clock.frames.size).toBe(0);
    expect(clock.timers.size).toBe(0);
  });

  it("replays a drag along both axes at its captured speed and capped rest", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<div data-ouro-slider-control data-name="slider"></div><button data-name="after">After</button>');
    const slider = host.querySelector<HTMLElement>("[data-ouro-slider-control]")!;
    pointer(slider, "pointerdown", 7, 10, 20, 0);
    pointer(slider, "pointermove", 7, 210, 420, 400);
    pointer(slider, "pointerup", 7, 210, 420, 800);
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    slider.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(heard).toEqual([]);
    const button = host.querySelector("button")!;
    button.click();
    const start = clock.now;
    const events: unknown[] = [];
    for (const type of ["pointerdown", "pointermove", "pointerup"]) slider.addEventListener(type, (raw) => {
      const event = raw as PointerEvent;
      events.push([event.type, event.clientX, event.clientY, event.buttons, event.pointerId, event.pointerType, event.isPrimary, clock.now - start]);
    });
    hydrate(slider); hydrate(button);
    clock.frame(); clock.frame(); clock.advance(0);
    clock.frame(); clock.frame(); clock.advance(0);
    expect(heard).toEqual([]);
    clock.advance(600);
    expect(events).toEqual([
      ["pointerdown", 10, 20, 1, 0, "touch", true, 0],
      ["pointermove", 60, 120, 1, 0, "touch", true, 100],
      ["pointermove", 110, 220, 1, 0, "touch", true, 200],
      ["pointermove", 160, 320, 1, 0, "touch", true, 300],
      ["pointermove", 210, 420, 1, 0, "touch", true, 400],
      ["pointerup", 210, 420, 0, 0, "touch", true, 600],
    ]);
    clock.drain(window);
    expect(heard).toEqual(["after"]);
    clock.advance(EARLY_ANSWER);
    expect(slider.getAnimations()).toHaveLength(0);
  });

  it.each([0, 2])("interrupts an in-flight drag after %s clicks and a new pointer press", (clicks) => {
    const clock = heldClock();
    const { host } = page('<div data-ouro-slider-control></div><button>Other</button>');
    const slider = host.querySelector<HTMLElement>("[data-ouro-slider-control]")!;
    const button = host.querySelector("button")!;
    pointer(slider, "pointerdown", 7, 10, 20, 0);
    pointer(slider, "pointermove", 7, 210, 420, 400);
    pointer(slider, "pointerup", 7, 210, 420, 400);
    let moves = 0;
    slider.addEventListener("pointermove", () => { moves += 1; });
    hydrate(slider);
    clock.frame(); clock.frame(); clock.advance(100);
    expect(moves).toBe(1);
    for (let index = 0; index < clicks; index++) button.click();
    pointer(button, "pointerdown", 8, 0, 0, 500);
    clock.advance(100);
    expect(clock.timers.size).toBe(0);
    clock.advance(500);
    expect(moves).toBe(1);
    expect(slider.getAnimations()).toHaveLength(0);
  });

  it.each(["div", "button"])("keeps every part of a %s point control's gesture through mid-gesture hydration", (tag) => {
    const clock = heldClock();
    const { host, window } = page(`<${tag} data-ouro-slider-control></${tag}>`);
    const control = host.querySelector<HTMLElement>("[data-ouro-slider-control]")!;
    const delivered: string[] = [];
    for (const type of ["pointerdown", "pointermove", "pointerup", "mousedown", "mouseup", "click"]) {
      control.addEventListener(type, () => delivered.push(type));
    }
    pointer(control, "pointerdown", 7, 10, 20, 0);
    hydrate(control);
    control.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    pointer(control, "pointermove", 7, 110, 220, 100);
    pointer(control, "pointerup", 7, 110, 220, 150);
    control.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    control.click();
    expect(delivered.filter((type) => type.startsWith("pointer") || tag === "button")).toEqual([]);
    clock.frame(); clock.frame(); clock.advance(0);
    clock.advance(150);
    clock.drain(window);
    expect(delivered.filter((type) => type.startsWith("pointer"))).toEqual([
      "pointerdown", "pointermove", "pointermove", "pointermove", "pointermove", "pointerup",
    ]);
    if (tag === "button") {
      delivered.length = 0;
      control.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      control.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      control.click();
      expect(delivered).toEqual(["mousedown", "mouseup", "click"]);
    }
  });

  it("treats a point-marked button as an ordinary press when point retention is disabled", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<button data-ouro-slider-control data-name="press">Press</button>', "#root", "fifo", { keepPoints: false });
    const control = host.querySelector("button")!;
    const delivered: string[] = [];
    control.addEventListener("pointerup", () => delivered.push("up"));
    pointer(control, "pointerdown", 7, 10, 20, 0);
    hydrate(control);
    pointer(control, "pointerup", 7, 10, 20, 100);
    control.click();
    expect(delivered).toEqual([]);
    expect(heard).toEqual([]);
    clock.drain(window);
    expect(heard).toEqual(["press"]);
  });

  it("keeps an in-flight point replay through its delayed compatibility mouseup and trailing click", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<button data-ouro-slider-control data-name="point">Point</button>');
    const control = host.querySelector("button")!;
    pointer(control, "pointerdown", 7, 10, 20, 0);
    pointer(control, "pointermove", 7, 110, 220, 400);
    pointer(control, "pointerup", 7, 110, 220, 450);
    const delivered: string[] = [];
    for (const type of ["pointerdown", "pointermove", "pointerup"]) control.addEventListener(type, () => delivered.push(type));
    hydrate(control);
    clock.frame(); clock.frame(); clock.advance(100);
    expect(delivered).toEqual(["pointerdown", "pointermove"]);
    control.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    control.click();
    clock.advance(350);
    clock.drain(window);
    expect(delivered).toEqual(["pointerdown", "pointermove", "pointermove", "pointermove", "pointermove", "pointerup"]);
    expect(heard).toEqual([]);
  });

  it("releases a point-marked button's native compatibility parts when its held gesture expires", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<button data-ouro-slider-control data-name="point">Point</button>');
    const control = host.querySelector("button")!;
    pointer(control, "pointerdown", 7, 10, 20, 0);
    control.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    hydrate(control);
    clock.advance(EARLY_PATIENCE + 1);
    clock.frame();
    expect(window.__ouroEarlyInput).toBe(0);
    const delivered: string[] = [];
    control.addEventListener("mouseup", () => delivered.push("up"));
    control.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    control.click();
    expect(delivered).toEqual(["up"]);
    expect(heard).toEqual(["point"]);
    expect(window.__ouroEarlyInput).toBe(0);
  });

  it.each(["outside", "stop", "down-handler", "move-handler"])("ends a replaying gesture when interrupted by %s", (where) => {
    const clock = heldClock();
    const { host, window } = page("<div data-ouro-slider-control></div><p>Elsewhere</p>");
    const control = host.querySelector<HTMLElement>("[data-ouro-slider-control]")!;
    pointer(control, "pointerdown", 7, 10, 20, 0);
    pointer(control, "pointermove", 7, 110, 220, 400);
    pointer(control, "pointerup", 7, 110, 220, 400);
    const delivered: string[] = [];
    for (const type of ["pointerdown", "pointermove", "pointerup"]) control.addEventListener(type, () => {
      delivered.push(type);
      if ((where === "down-handler" && type === "pointerdown") || (where === "move-handler" && type === "pointermove")) window.__ouroEarlyStop!();
    });
    hydrate(control);
    clock.frame(); clock.frame(); clock.advance(0);
    if (where === "outside") {
      host.querySelector("p")!.click();
      clock.frame();
      expect(window.__ouroEarlyInput).toBe(0);
    } else if (where === "stop") window.__ouroEarlyStop!();
    else if (where === "move-handler") clock.advance(100);
    if (where !== "outside") {
      expect(clock.timers.size).toBe(0);
      expect(clock.frames.size).toBe(0);
    }
    clock.advance(600);
    expect(delivered).toEqual(where === "move-handler" ? ["pointerdown", "pointermove"] : ["pointerdown"]);
  });

  it("lets a gesture expire without continuing to swallow that finger's native events", () => {
    const clock = heldClock();
    const { host, window } = page("<div data-ouro-slider-control></div>");
    const control = host.querySelector<HTMLElement>("[data-ouro-slider-control]")!;
    pointer(control, "pointerdown", 7, 10, 20, 0);
    clock.advance(EARLY_PATIENCE + 1);
    clock.frame();
    expect(window.__ouroEarlyInput).toBe(0);
    hydrate(control);
    let moves = 0;
    control.addEventListener("pointermove", () => { moves += 1; });
    pointer(control, "pointermove", 7, 20, 30, 10_001);
    expect(moves).toBe(1);
    expect(control.getAnimations()).toHaveLength(0);
  });

  it("replays input at its exact patience boundary without needing a newer interaction", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<button data-name="press">Press</button>');
    const control = host.querySelector("button")!;
    control.click();
    clock.advance(EARLY_PATIENCE);
    hydrate(control);
    clock.drain(window);
    expect(heard).toEqual(["press"]);
  });

  it.each(["disabled", "detached", "expired"])("drops a %s unhydrated FIFO head without delaying the next ready action", (why) => {
    const clock = heldClock();
    const { host, heard, window } = page('<button data-name="old">Old</button><button data-name="new">New</button>');
    const [old, fresh] = [...host.querySelectorAll("button")] as [HTMLButtonElement, HTMLButtonElement];
    old.click();
    if (why === "disabled") old.disabled = true;
    else if (why === "detached") old.remove();
    else clock.advance(EARLY_PATIENCE + 1);
    fresh.click();
    hydrate(fresh);
    clock.drain(window);
    expect(heard).toEqual(["new"]);
  });

  it.each(["pending", "scheduled"])("restores a %s control that becomes unavailable without a newer press", (when) => {
    const clock = heldClock();
    const { host, heard, window } = page('<button data-name="press">Press</button>');
    const control = host.querySelector("button")!;
    control.click();
    if (when === "scheduled") {
      hydrate(control);
      clock.frame(); clock.frame();
    }
    control.disabled = true;
    clock.advance(0);
    clock.drain(window);
    expect(heard).toEqual([]);
    expect(control.getAnimations()).toHaveLength(0);
  });

  it("gives hydration effects a frame even when several inputs arrive before that frame", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<button data-name="a">A</button><button data-name="b">B</button>');
    for (const control of host.querySelectorAll("button")) { control.click(); hydrate(control); }
    clock.frame(); clock.advance(0);
    expect(heard).toEqual([]);
    clock.drain(window);
    expect(heard).toEqual(["a", "b"]);
  });

  it.each(["press", "text"])("invalidates moved %s synchronously during another field's replay", (kind) => {
    const clock = heldClock();
    const { host, heard, window } = page(`<section>${kind === "press" ? '<button data-name="old">Old</button>' : '<input data-old />'}</section><input data-new /><section data-destination></section>`);
    const old = host.querySelector<HTMLElement>("[data-name],[data-old]")!;
    const fresh = host.querySelector<HTMLInputElement>("[data-new]")!;
    if (kind === "press") old.click();
    else {
      (old as HTMLInputElement).value = "old";
      old.dispatchEvent(new Event("input", { bubbles: true }));
      old.addEventListener("input", () => heard.push("old"));
      (old as HTMLInputElement).value = "server";
    }
    fresh.value = "fresh"; fresh.dispatchEvent(new Event("input", { bubbles: true }));
    fresh.addEventListener("input", () => host.querySelector("[data-destination]")!.append(old));
    hydrate(old); hydrate(fresh);
    clock.frame(); clock.frame();
    expect(heard).toEqual([]);
    expect(old.getAnimations()).toHaveLength(0);
    clock.drain(window);
  });

  it("can reapply controlled text without an optional trace hook", () => {
    const clock = heldClock();
    const { host, window } = page("<input/>");
    const field = host.querySelector("input")!;
    const props = { value: "server" };
    Object.assign(field, { "__reactProps$test": props });
    field.value = "early"; field.dispatchEvent(new Event("input", { bubbles: true }));
    hydrate(field);
    clock.frame(); clock.frame();
    field.value = "server";
    clock.frame();
    expect(field.value).toBe("early");
    props.value = "early";
    clock.drain(window);
  });

  it.each([true, false])("respects held native-submit text dependencies with holdFormSends %s", (holdFormSends) => {
    const clock = heldClock();
    const { host, heard, window } = page("<form><input/><button>Send</button></form>", "#root", "fifo", { holdFormSends });
    const field = host.querySelector("input")!;
    const button = host.querySelector("button")!;
    host.querySelector("form")!.addEventListener("submit", (event) => { event.preventDefault(); heard.push(`send:${field.value}`); });
    field.value = "early"; field.dispatchEvent(new Event("input", { bubbles: true }));
    button.click();
    expect(heard).toEqual([]);
    field.value = "server"; hydrate(button);
    for (let index = 0; index < 4; index++) { clock.frame(); clock.advance(0); }
    expect(heard).toEqual(holdFormSends ? [] : ["send:server"]);
    hydrate(field);
    clock.drain(window);
    expect(heard).toEqual(holdFormSends ? ["send:early"] : ["send:server"]);
    expect(field.value).toBe("early");
  });

  it.each(["click", "requestSubmit"])("leaves a native %s send independent of retained text in another form", (kind) => {
    const clock = heldClock();
    const { host, heard, window } = page('<form><input/></form><form method="post"><button>Send</button></form>');
    const field = host.querySelector("input")!;
    const form = host.querySelectorAll("form")[1]!;
    form.addEventListener("submit", (event) => { event.preventDefault(); heard.push("send"); });
    field.value = "early"; field.dispatchEvent(new Event("input", { bubbles: true }));
    field.value = "server";
    if (kind === "click") form.querySelector("button")!.click();
    else form.requestSubmit();
    expect(heard).toEqual(["send"]);
    expect(field.value).toBe("server");
    hydrate(field);
    clock.drain(window);
    expect(field.value).toBe("early");
    expect(heard).toEqual(["send"]);
  });

  it("keeps a recent native send when an older choice expires", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<form method="post"><button type="button" role="checkbox" data-name="choice">Choice</button><button type="submit">Send</button></form>');
    const form = host.querySelector("form")!;
    const choice = host.querySelector("button")!;
    const submitter = host.querySelectorAll("button")[1]!;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      heard.push(`send:${event.submitter === submitter}`);
    });
    choice.click();
    clock.advance(EARLY_PATIENCE - 1);
    form.requestSubmit(submitter);
    expect(heard).toEqual([]);
    clock.advance(2);
    hydrate(choice);
    clock.drain(window);
    expect(heard).toEqual(["send:true"]);
  });

  it.each(["button", "reset", "choice", "outside"])("does not delay a %s action behind unrelated retained text", (kind) => {
    const clock = heldClock();
    const button = kind === "choice" ? '<button role="checkbox" data-name="press">Choice</button>' : `<button type="${kind === "reset" ? "reset" : "button"}" data-name="press">Press</button>`;
    const { host, heard, window } = page(kind === "outside" ? `<input/>${button}` : `<form><input/>${button}</form>`);
    host.querySelector("form")?.addEventListener("submit", (event) => event.preventDefault());
    const field = host.querySelector("input")!;
    field.value = "early"; field.dispatchEvent(new Event("input", { bubbles: true }));
    const control = host.querySelector("button")!;
    control.click(); hydrate(control);
    for (let index = 0; index < 4; index++) { clock.frame(); clock.advance(0); }
    expect(heard).toEqual(["press"]);
    hydrate(field);
    clock.drain(window);
  });

  it.each(["ordinary", "disabled-holding"])("discards earlier last-mode choices for an %s action", (kind) => {
    const clock = heldClock();
    const { host, heard, window } = page(`<form><button type="button" role="checkbox" data-name="choice">Choice</button><button type="${kind === "ordinary" ? "button" : "submit"}" data-name="next">Next</button></form>`, "#root", "last", { holdFormSends: kind !== "disabled-holding" });
    host.querySelector("form")!.addEventListener("submit", (event) => event.preventDefault());
    for (const control of host.querySelectorAll("button")) { control.click(); hydrate(control); }
    clock.drain(window);
    expect(heard).toEqual(["next"]);
  });

  it("does not swallow a native choice's change merely because another choice is pending", () => {
    const clock = heldClock();
    const { host, window } = page('<input type="checkbox"/><input type="checkbox"/>', "#root", "fifo", { nativeChoices: true });
    const [first, other] = [...host.querySelectorAll("input")] as [HTMLInputElement, HTMLInputElement];
    first.click();
    let changes = 0;
    other.addEventListener("change", () => { changes += 1; });
    other.checked = true;
    other.dispatchEvent(new Event("change", { bubbles: true }));
    expect(changes).toBe(1);
    hydrate(first);
    clock.drain(window);
    expect(other.checked).toBe(true);
  });

  it("replays the default native choice as a click against its hydrated state, not a checked snapshot", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<input type="checkbox" data-name="choice"/>');
    const control = host.querySelector("input")!;
    control.click();
    expect(control.checked).toBe(false);
    control.checked = true;
    hydrate(control);
    clock.drain(window);
    expect(heard).toEqual(["choice"]);
    expect(control.checked).toBe(false);
  });

  it("keeps one send per form with its first submitter without losing another form's send", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<form><button type="button" role="checkbox" data-name="a">A</button><button id="first">First</button><button id="second">Second</button></form><form><button type="button" role="checkbox" data-name="b">B</button><button id="other">Other</button></form>');
    const [a, b] = [...host.querySelectorAll("form")] as [HTMLFormElement, HTMLFormElement];
    for (const form of [a, b]) form.addEventListener("submit", (event) => { event.preventDefault(); heard.push(event.submitter!.id); });
    const choices = [...host.querySelectorAll<HTMLElement>("[data-name]")];
    for (const choice of choices) choice.click();
    a.requestSubmit(host.querySelector<HTMLButtonElement>("#first")!);
    a.requestSubmit(host.querySelector<HTMLButtonElement>("#second")!);
    b.requestSubmit(host.querySelector<HTMLButtonElement>("#other")!);
    hydrate(choices[0]!);
    for (let index = 0; index < 4; index++) { clock.frame(); clock.advance(0); }
    expect(heard).toEqual(["a", "first"]);
    hydrate(choices[1]!);
    clock.drain(window);
    expect(heard).toEqual(["a", "first", "b", "other"]);
  });

  it("leaves a native form outside the capture scope alone even with a pending choice inside it", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<form><input type="checkbox" data-inside/><button>Send</button></form>', "[data-inside]");
    const form = host.querySelector("form")!;
    form.addEventListener("submit", (event) => { event.preventDefault(); heard.push("send"); });
    host.querySelector("input")!.click();
    form.requestSubmit();
    expect(heard).toEqual(["send"]);
    hydrate(host.querySelector("input")!);
    clock.drain(window);
    expect(heard).toEqual(["send"]);
  });

  it("lets a replayed form handler deliver its own mouse and click effects without recapturing them", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<form><button type="button" role="checkbox" data-name="choice">Choice</button></form><button data-name="effect">Effect</button>');
    const [choice, effect] = [...host.querySelectorAll("button")] as [HTMLButtonElement, HTMLButtonElement];
    effect.addEventListener("mousedown", () => heard.push("down"));
    const form = host.querySelector("form")!;
    form.addEventListener("submit", (event) => {
      event.preventDefault(); heard.push("send");
      effect.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      effect.click();
    });
    choice.click(); form.requestSubmit();
    hydrate(choice);
    clock.drain(window);
    expect(heard).toEqual(["choice", "send", "down", "effect"]);
  });

  it("releases completed gesture feedback and its retained finish callback exactly once", async () => {
    const clock = heldClock();
    const { host } = page("<div data-ouro-slider-control></div><p>Waiting</p><button>Other</button>");
    const control = host.querySelector<HTMLElement>("[data-ouro-slider-control]")!;
    pointer(control, "pointerdown", 7, 10, 20, 0);
    pointer(control, "pointermove", 7, 110, 220, 400);
    pointer(control, "pointerup", 7, 110, 220, 400);
    hydrate(control);
    const added = vi.spyOn(Set.prototype, "add");
    const begin = added.mock.calls.length;
    clock.frame(); clock.frame(); clock.advance(0);
    const finishes = added.mock.calls.slice(begin).flatMap(([value], index) => {
      const store = added.mock.contexts[begin + index];
      return store instanceof Set && typeof value === "function" ? [{ store, value }] : [];
    });
    expect(finishes.length).toBeGreaterThan(0);
    const cancelled = vi.spyOn(control.getAnimations()[0]!, "cancel");
    host.querySelector("p")!.textContent = "Ready";
    await Promise.resolve();
    for (const { store, value } of finishes) expect(store.has(value)).toBe(false);
    pointer(host.querySelector("button")!, "pointerdown", 8, 0, 0, 100);
    clock.advance(100);
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(clock.timers.size).toBe(0);
  });

  it("ignores non-element targets at the window, document and text node without runtime errors", () => {
    const clock = heldClock();
    const frame = document.createElement("iframe");
    document.body.append(frame); roots.push(frame);
    const owner = frame.contentWindow! as EarlyInputWindow;
    const doc = owner.document;
    doc.body.innerHTML = "<p>Text</p>";
    const errors: string[] = [];
    const error = (event: ErrorEvent) => { errors.push(event.message); event.preventDefault(); };
    owner.addEventListener("error", error);
    window.addEventListener("error", error, true);
    cleanups.push(() => {
      owner.removeEventListener("error", error);
      window.removeEventListener("error", error, true);
    });
    cleanups.push(keepEarlyInput(owner, EARLY_CONTROLS, EARLY_POINTS, EARLY_FIELDS, "html", EARLY_PATIENCE, EARLY_ANSWER, { nativeChoices: true }));
    for (const target of [owner, doc, doc.querySelector("p")!.firstChild!]) {
      for (const type of ["click", "input", "change", "pointerdown", "pointermove", "pointerup", "pointercancel", "submit", "keydown"]) {
        target.dispatchEvent(type === "keydown" ? new KeyboardEvent(type, { key: "Enter", bubbles: true }) : new Event(type, { bubbles: true }));
      }
    }
    expect(errors).toEqual([]);
    expect(owner.__ouroEarlyInput ?? 0).toBe(0);
    expect(clock.timers.size).toBe(0);
  });

  it("tracks only the held finger, ignores another cancellation and clears cancelled click ownership", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<div data-ouro-slider-control></div><button data-name="button">Button</button>');
    const slider = host.querySelector<HTMLElement>("[data-ouro-slider-control]")!;
    pointer(slider, "pointerdown", 7, 10, 20, 0);
    const replayed: number[] = [];
    const otherMoves: number[] = [];
    slider.addEventListener("pointerdown", (event) => { replayed.push(event.pointerId); });
    slider.addEventListener("pointermove", (event) => { otherMoves.push(event.pointerId); });
    hydrate(slider);
    pointer(slider, "pointermove", 8, 999, 999, 100);
    expect(otherMoves).toEqual([8]);
    pointer(slider, "pointerup", 8, 999, 999, 100);
    pointer(slider, "pointercancel", 8, 999, 999, 100);
    clock.frame(); clock.frame(); clock.advance(0);
    expect(replayed).toEqual([]);
    expect(slider.getAnimations()).toHaveLength(1);
    pointer(slider, "pointercancel", 7, 10, 20, 100);
    expect(window.__ouroEarlyInput).toBe(0);
    expect(slider.getAnimations()).toHaveLength(0);
    const button = host.querySelector("button")!;
    pointer(button, "pointerdown", 9, 0, 0, 200);
    hydrate(button);
    pointer(button, "pointercancel", 9, 0, 0, 200);
    button.click();
    expect(heard).toEqual(["button"]);
  });

  it("keeps the latest text of each field until its controlled state confirms it", () => {
    const clock = heldClock();
    const { host, window } = page('<input placeholder="Search"/><textarea></textarea>');
    const field = host.querySelector("input")!;
    const other = host.querySelector("textarea")!;
    const traces: string[] = [];
    window.__ouroEarlyTrace = (line) => traces.push(line);
    field.value = "first";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    other.value = "other";
    other.dispatchEvent(new Event("input", { bubbles: true }));
    field.value = "latest";
    field.dispatchEvent(new Event("change", { bubbles: true }));
    expect(window.__ouroEarlyInput).toBe(2);
    const props = { value: "server" };
    Object.assign(field, { cache: { value: "latest" }, "prefix__reactProps$other": { value: "latest" }, "__reactProps$test": props });
    Object.assign(other, { "__reactProps$test": undefined });
    hydrate(field); hydrate(other);
    const events: string[] = [];
    for (const type of ["input", "change"]) host.addEventListener(type, (event) => {
      if (event.target === field) events.push(`${type}:${field.value}`);
    });
    field.value = "server"; other.value = "";
    clock.frame(); clock.frame();
    expect(field.value).toBe("latest");
    expect(other.value).toBe("other");
    field.value = "rewritten";
    clock.frame(); clock.frame();
    expect(events).toEqual(["input:latest", "change:latest", "input:latest", "change:latest"]);
    expect(window.__ouroEarlyInput).toBe(1);
    props.value = "latest";
    clock.frame();
    expect(window.__ouroEarlyInput).toBe(0);
    expect(traces).toEqual([
      "kept text in textarea is applied (replayed 1 time)",
      "React wrote over the kept text in Search; putting it back",
      "kept text in Search is applied (replayed 2 times)",
    ]);
    const late = document.createElement("input");
    host.querySelector("#root")!.append(late);
    late.value = "new input"; late.dispatchEvent(new Event("input", { bubbles: true }));
    expect(window.__ouroEarlyInput).toBe(1);
    hydrate(late); late.value = "";
    clock.drain(window);
    expect(late.value).toBe("new input");
  });

  it.each([10_000, 10_001])("keeps input exactly through its patience boundary at %s ms despite newer input", (age) => {
    const clock = heldClock();
    const { host, heard, window } = page('<form method="post"><button type="button" role="checkbox" data-name="old">Old</button><input/></form><button data-name="new">New</button>');
    const form = host.querySelector("form")!;
    const field = host.querySelector("input")!;
    const [old, fresh] = [...host.querySelectorAll("button")] as [HTMLButtonElement, HTMLButtonElement];
    let sends = 0;
    form.addEventListener("submit", (event) => { event.preventDefault(); sends += 1; });
    old.click();
    field.value = "early"; field.dispatchEvent(new Event("input", { bubbles: true }));
    form.requestSubmit();
    clock.advance(age);
    fresh.click();
    hydrate(old); hydrate(fresh); hydrate(field);
    field.value = "server";
    clock.drain(window);
    expect(heard).toEqual(age === 10_000 ? ["old", "new"] : ["new"]);
    expect(field.value).toBe(age === 10_000 ? "early" : "server");
    expect(sends).toBe(age === 10_000 ? 1 : 0);
  });

  it("lets fresh typing on a hydrated field supersede its replayed snapshot", () => {
    const clock = heldClock();
    const { host, window } = page("<input/>");
    const field = host.querySelector("input")!;
    const props = { value: "server" };
    Object.assign(field, { "__reactProps$test": props });
    field.value = "old";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    hydrate(field);
    const events: string[] = [];
    for (const type of ["input", "change"]) field.addEventListener(type, () => events.push(`${type}:${field.value}`));
    clock.frame(); clock.frame();
    expect(window.__ouroEarlyInput).toBe(1);
    clock.advance(1);
    field.value = "fresh";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    clock.frame();
    expect(field.value).toBe("fresh");
    expect(events).toEqual(["input:old", "change:old", "input:fresh"]);
    clock.drain(window);
  });

  it("renews patience for fresh typing before that field hydrates", () => {
    const clock = heldClock();
    const { host, window } = page("<input/>");
    const field = host.querySelector("input")!;
    field.value = "old";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    clock.advance(10_000);
    field.value = "fresh";
    field.dispatchEvent(new Event("change", { bubbles: true }));
    clock.advance(1);
    field.value = "server";
    hydrate(field);
    clock.drain(window);
    expect(field.value).toBe("fresh");
  });

  it("lets go of all expired input, text and form sends when no newer input keeps the coordinator live", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<form method="post"><button type="button" role="checkbox" data-name="old">Old</button><input/></form>');
    const form = host.querySelector("form")!;
    const field = host.querySelector("input")!;
    form.addEventListener("submit", (event) => { event.preventDefault(); heard.push("send"); });
    host.querySelector("button")!.click();
    field.value = "early"; field.dispatchEvent(new Event("input", { bubbles: true }));
    form.requestSubmit();
    clock.advance(10_001);
    clock.frame();
    expect(window.__ouroEarlyInput).toBe(0);
    expect(host.querySelector("button")!.getAnimations()).toHaveLength(0);
    field.value = "server";
    hydrate(field); hydrate(host.querySelector("button")!);
    clock.frame(); clock.advance(0);
    expect(field.value).toBe("server");
    expect(heard).toEqual([]);
  });

  it("does not mistake unrelated node properties for React hydration", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<button data-name="press">Press</button>');
    const button = host.querySelector("button")!;
    Object.assign(button, { cache: {}, "prefix__reactFiber$other": {} });
    button.click();
    clock.frame(); clock.frame(); clock.advance(0);
    expect(heard).toEqual([]);
    expect(window.__ouroEarlyInput).toBe(1);
    hydrate(button);
    clock.drain(window);
    expect(heard).toEqual(["press"]);
  });

  it.each([
    ['<input type="radio" name="a" data-name="a"/><input type="radio" name="b" data-name="b"/>', ["a", "b"]],
    ['<input type="radio" data-name="a"/><input type="radio" data-name="b"/>', ["a", "b"]],
    ['<div role="radiogroup"><input type="radio" name="a" data-name="a"/><button type="button" data-name="b">B</button></div>', ["a", "b"]],
    ['<div role="radiogroup"><input type="radio" name="a" data-name="a"/><button type="button" role="radio" data-name="b">B</button></div>', ["b"]],
    ['<div role="radiogroup"><button type="button" role="radio" name="a" data-name="a">A</button><input type="radio" name="b" data-name="b"/></div>', ["b"]],
  ] as const)("coalesces only actual radio peers in %s", (markup, expected) => {
    const clock = heldClock();
    const { host, heard, window } = page(`<form>${markup}</form>`);
    const controls = [...host.querySelectorAll<HTMLElement>("[data-name]")];
    for (const control of controls) control.click();
    for (const control of controls) hydrate(control);
    clock.drain(window);
    expect(heard).toEqual(expected);
  });

  it("uses native external form ownership and role controls' nearest form", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<form id="a" method="post"><div role="checkbox" data-name="choice">Choice</div><button type="submit" data-name="send">Send</button></form><form id="b"></form><input type="radio" form="a" name="same" data-name="a"/><input type="radio" form="b" name="same" data-name="b"/>');
    host.querySelectorAll("form").forEach((form) => form.addEventListener("submit", (event) => event.preventDefault()));
    const controls = [...host.querySelectorAll<HTMLElement>("[data-name]")];
    for (const control of controls) control.click();
    for (const control of controls) hydrate(control);
    clock.drain(window);
    expect(heard).toEqual(["choice", "send", "a", "b"]);
  });

  it.each(["outside", "no-form"])("does not preserve another form's last-mode choices for a %s send", (where) => {
    const clock = heldClock();
    const other = '<button type="submit" data-name="other">Other</button>';
    const { host, heard, window } = page(`<form><button type="button" role="checkbox" data-name="choice">Choice</button><button type="submit" data-name="send">Send</button></form>${where === "outside" ? `<form>${other}</form>` : other}`, "#root", "last");
    host.querySelectorAll("form").forEach((form) => form.addEventListener("submit", (event) => event.preventDefault()));
    const controls = [...host.querySelectorAll<HTMLElement>("[data-name]")];
    for (const control of controls) control.click();
    for (const control of controls) hydrate(control);
    clock.drain(window);
    expect(heard).toEqual(["other"]);
  });

  it.each([{}, { mode: "last", keepText: false, keepPoints: false, holdFormSends: false, nativeChoices: true, scope: '[data-name="</script><!--"]', patience: 25, answerWithin: 50 }] as const)("runs a standalone serialized program with option round-tripping for %s", (options) => {
    vi.spyOn(inputSource, "toString").mockReturnValue("function(w,...args){w.received=args}");
    const owner: { received?: unknown[] } = {};
    new Function("window", earlyInputScript(options))(owner);
    expect(owner.received).toEqual([
      EARLY_CONTROLS, EARLY_POINTS, EARLY_FIELDS, "scope" in options ? options.scope : "html",
      "patience" in options ? options.patience : EARLY_PATIENCE,
      "answerWithin" in options ? options.answerWithin : EARLY_ANSWER,
      { mode: options.mode ?? "fifo", keepText: options.keepText ?? true, keepPoints: options.keepPoints ?? true, holdFormSends: options.holdFormSends ?? true, nativeChoices: options.nativeChoices ?? false },
    ]);
  });

  it("reports a serialized startup failure instead of silently losing early input", () => {
    vi.spyOn(inputSource, "toString").mockReturnValue("function(){throw new Error('invalid scope')}");
    const errors: unknown[][] = [];
    new Function("window", "console", earlyInputScript())({}, { error: (...args: unknown[]) => errors.push(args) });
    expect(errors).toHaveLength(1);
    expect(errors[0]![0]).toBe("[ouro-ui] EarlyInput: could not start. Fix: check the inline script and its scope.");
    expect(errors[0]![1]).toBeInstanceOf(Error);
    expect((errors[0]![1] as Error).message).toBe("invalid scope");
  });

  it("holds an early press before an already registered document capture handler sees it", () => {
    const clock = heldClock();
    const frame = document.createElement("iframe");
    document.body.append(frame); roots.push(frame);
    const owner = frame.contentWindow!;
    const doc = owner.document;
    doc.body.innerHTML = "<button>Press</button>";
    let heard = 0;
    doc.addEventListener("click", () => { heard += 1; }, true);
    cleanups.push(keepEarlyInput(owner, EARLY_CONTROLS, EARLY_POINTS, EARLY_FIELDS, "html", EARLY_PATIENCE, EARLY_ANSWER));
    const button = doc.querySelector("button")!;
    button.click();
    expect(heard).toBe(0);
    hydrate(button);
    clock.drain(owner);
    expect(heard).toBe(1);
  });

  it("keeps feedback through a head preload and its own style change, then releases it for the page's answer", async () => {
    const clock = heldClock();
    const frame = document.createElement("iframe");
    document.body.append(frame); roots.push(frame);
    const owner = frame.contentWindow!;
    const doc = owner.document;
    doc.body.innerHTML = "<button>Load</button><p>Waiting</p>";
    const stop = keepEarlyInput(owner, EARLY_CONTROLS, EARLY_POINTS, EARLY_FIELDS, "html", EARLY_PATIENCE, EARLY_ANSWER);
    cleanups.push(stop);
    const button = doc.querySelector("button")!;
    button.click(); hydrate(button);
    clock.frame(); clock.frame(); clock.advance(0); clock.frame();
    const animation = button.getAnimations()[0]!;
    const cancelled = vi.spyOn(animation, "cancel");
    const link = doc.createElement("link");
    link.rel = "preload";
    doc.head.append(link);
    button.style.color = "red";
    await Promise.resolve();
    expect(button.getAnimations()).toEqual([animation]);
    expect(owner.getComputedStyle(button).opacity).toBe("0.8");
    button.style.color = "blue";
    doc.querySelector("p")!.textContent = "Ready";
    await Promise.resolve();
    expect(button.getAnimations()).toHaveLength(0);
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(clock.timers.size).toBe(0);
    const cleared = clock.clear.mock.calls.length;
    stop();
    expect(clock.clear.mock.calls).toHaveLength(cleared);
    expect(cancelled).toHaveBeenCalledTimes(1);
  });

  it.each(["input", "change"])("releases replay feedback on captured %s even when the field stops bubbling", (type) => {
    const clock = heldClock();
    const { host, window } = page("<button>Load</button><input/>", "#root", "fifo", { keepText: false });
    const button = host.querySelector("button")!;
    const field = host.querySelector("input")!;
    button.click(); hydrate(button);
    clock.drain(window);
    expect(button.getAnimations()).toHaveLength(1);
    field.addEventListener(type, (event) => event.stopPropagation());
    field.dispatchEvent(new Event(type, { bubbles: true }));
    expect(button.getAnimations()).toHaveLength(0);
    expect(clock.timers.size).toBe(0);
  });

  it.each(["characterData", "attributes", "elsewhere-style", "pressed-state"])("releases replay feedback when the page answers through %s", async (kind) => {
    const clock = heldClock();
    const { host, window } = page("<button>Load</button><p>Waiting</p>");
    const button = host.querySelector("button")!;
    const message = host.querySelector("p")!;
    button.click(); hydrate(button);
    clock.drain(window);
    expect(button.getAnimations()).toHaveLength(1);
    if (kind === "characterData") message.firstChild!.nodeValue = "Ready";
    else if (kind === "attributes") message.setAttribute("data-state", "ready");
    else if (kind === "elsewhere-style") message.style.color = "red";
    else button.setAttribute("aria-expanded", "true");
    await Promise.resolve();
    expect(button.getAnimations()).toHaveLength(0);
    expect(clock.timers.size).toBe(0);
  });

  it("keeps a newer press's feedback owned when an older replay finishes", () => {
    const clock = heldClock();
    const { host, window } = page("<button>First</button><button>Second</button><button>Third</button>");
    const [first, second, third] = [...host.querySelectorAll("button")] as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement];
    first.click(); hydrate(first);
    clock.drain(window);
    second.click();
    host.dispatchEvent(new Event("input"));
    expect(second.getAnimations()).toHaveLength(1);
    third.click();
    expect(second.getAnimations()).toHaveLength(0);
    expect(third.getAnimations()).toHaveLength(1);
  });

  it.each(["press", "send"])("captures another early press after a %s replay instead of leaving replay mode on", (kind) => {
    const clock = heldClock();
    const { host, heard, window } = page('<form method="post"><button type="button" role="checkbox" data-name="choice">Choice</button></form><button data-name="next">Next</button>');
    const choice = host.querySelector("button")!;
    const next = host.querySelectorAll("button")[1]!;
    const form = host.querySelector("form")!;
    form.addEventListener("submit", (event) => { event.preventDefault(); heard.push("send"); });
    choice.click();
    if (kind === "send") form.requestSubmit();
    hydrate(choice);
    clock.drain(window);
    expect(heard).toEqual(kind === "send" ? ["choice", "send"] : ["choice"]);
    next.click();
    expect(heard).not.toContain("next");
    hydrate(next);
    clock.drain(window);
    expect(heard.at(-1)).toBe("next");
  });

  it("releases its active timers, frame, observers and capture listeners without retaining completed tasks", () => {
    const clock = heldClock();
    const added = vi.spyOn(EventTarget.prototype, "addEventListener");
    const removed = vi.spyOn(EventTarget.prototype, "removeEventListener");
    const observed = vi.spyOn(MutationObserver.prototype, "observe");
    const disconnected = vi.spyOn(MutationObserver.prototype, "disconnect");
    const { host, window } = page("<button>Load</button>");
    const button = host.querySelector("button")!;
    button.click(); hydrate(button);
    clock.frame(); clock.frame(); clock.advance(0);
    const active = [...clock.timers.keys()];
    const completed = clock.set.mock.results.map((result) => result.value).filter((id) => !clock.timers.has(id));
    const frames = [...clock.frames.keys()];
    expect(active.length).toBeGreaterThan(0);
    expect(completed.length).toBeGreaterThan(0);
    expect(frames.length).toBeGreaterThan(0);
    const captures = added.mock.calls.flatMap(([type, listener, options], index) => {
      const capture = options === true || (typeof options === "object" && options?.capture);
      return capture ? [{ target: added.mock.contexts[index], type, listener }] : [];
    });
    const observers = [...observed.mock.contexts];
    const clears = clock.clear.mock.calls.length;
    window.__ouroEarlyStop!();
    for (const id of active) expect(clock.clear.mock.calls.slice(clears).some(([cleared]) => cleared === id)).toBe(true);
    for (const id of completed) expect(clock.clear.mock.calls.slice(clears).some(([cleared]) => cleared === id)).toBe(false);
    for (const id of frames) expect(clock.cancel.mock.calls.some(([cancelled]) => cancelled === id)).toBe(true);
    for (const observer of observers) expect(disconnected.mock.contexts).toContain(observer);
    for (const { target, type, listener } of captures) {
      expect(removed.mock.calls.some(([name, handler, capture], index) => removed.mock.contexts[index] === target && name === type && handler === listener && capture === true)).toBe(true);
    }
    expect(button.getAnimations()).toHaveLength(0);
    expect(clock.timers.size).toBe(0);
    expect(clock.frames.size).toBe(0);
  });

  it("captures the whole pointer, mouse and touch press when hydration happens between its parts", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<button data-name="press">Press</button>');
    const button = host.querySelector("button")!;
    const parts = ["pointerdown", "mousedown", "touchstart", "pointerup", "mouseup", "touchend"];
    const delivered: string[] = [];
    for (const part of parts) button.addEventListener(part, () => delivered.push(part));
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    hydrate(button);
    for (const part of parts.slice(1)) button.dispatchEvent(new Event(part, { bubbles: true }));
    button.click();
    expect(delivered).toEqual([]);
    expect(heard).toEqual([]);
    clock.drain(window);
    expect(heard).toEqual(["press"]);
    for (const part of parts) button.dispatchEvent(new Event(part, { bubbles: true }));
    expect(delivered).toEqual(parts);
  });

  it.each(["keepText", "keepPoints", "holdFormSends"] as const)("disables only %s while keeping ordinary early presses", (feature) => {
    const clock = heldClock();
    const { host, heard, window } = page('<form method="post"><input/><button type="button" role="checkbox" data-name="choice">Choice</button></form><div data-ouro-slider-control></div>', "#root", "fifo", { [feature]: false });
    const field = host.querySelector("input")!;
    const slider = host.querySelector<HTMLElement>("[data-ouro-slider-control]")!;
    const form = host.querySelector("form")!;
    let sends = 0;
    form.addEventListener("submit", (event) => { event.preventDefault(); sends += 1; });
    if (feature === "keepText") {
      field.value = "native"; field.dispatchEvent(new Event("input", { bubbles: true }));
    } else if (feature === "keepPoints") pointer(slider, "pointerdown", 7, 10, 20, 0);
    expect(window.__ouroEarlyInput ?? 0).toBe(0);
    const choice = host.querySelector("button")!;
    choice.click();
    if (feature === "holdFormSends") {
      form.requestSubmit();
      expect(sends).toBe(1);
      expect(window.__ouroEarlyInput).toBe(1);
    }
    hydrate(choice);
    clock.drain(window);
    expect(heard).toEqual(["choice"]);
  });

  it("does not confuse a pending combobox's text with a native checkbox choice", () => {
    const clock = heldClock();
    const { host, window } = page('<input role="combobox"/><input type="checkbox"/>', "#root", "fifo", { nativeChoices: true });
    const field = host.querySelector<HTMLInputElement>('[role="combobox"]')!;
    field.click();
    field.value = "query"; field.dispatchEvent(new Event("input", { bubbles: true }));
    expect(window.__ouroEarlyInput).toBe(2);
    hydrate(field); field.value = "";
    clock.drain(window);
    expect(field.value).toBe("query");
    const box = hydrate(host.querySelector<HTMLInputElement>('[type="checkbox"]')!);
    let changes = 0;
    box.addEventListener("change", () => { changes += 1; });
    box.dispatchEvent(new Event("change", { bubbles: true }));
    expect(changes).toBe(1);
  });

  it("isolates a pending native checkbox's input and change until its single replay", () => {
    const clock = heldClock();
    const { host, window } = page('<input type="checkbox"/>', "#root", "fifo", { nativeChoices: true });
    const box = host.querySelector("input")!;
    const events: string[] = [];
    for (const type of ["input", "change"]) host.addEventListener(type, () => events.push(type));
    box.click();
    expect(box.checked).toBe(true);
    expect(events).toEqual([]);
    hydrate(box);
    clock.drain(window);
    expect(events).toEqual(["input", "change"]);
  });

  it("leaves controls and text outside its root alone and drops a detached root's retained press", () => {
    const clock = heldClock();
    const { host, heard, window } = page('<button data-name="outside">Outside</button><input/><button data-name="inside">Inside</button>');
    const [outside, inside] = [...host.querySelectorAll("button")] as [HTMLButtonElement, HTMLButtonElement];
    const field = host.querySelector("input")!;
    host.append(outside, field);
    outside.click();
    field.value = "outside"; field.dispatchEvent(new Event("input", { bubbles: true }));
    expect(heard).toEqual(["outside"]);
    expect(window.__ouroEarlyInput ?? 0).toBe(0);
    inside.click();
    hydrate(inside);
    host.remove();
    clock.drain(window);
    expect(heard).toEqual(["outside"]);
  });

  it.each(["field", "form", "submitter"] as const)("drops the identity of a removed and reinserted %s without discarding an unrelated choice", async (part) => {
    const clock = heldClock();
    const { host, heard, window } = page('<form id="kept" method="post"><input/><button type="submit">Send</button></form><button type="button" role="checkbox" form="kept" data-name="choice">Choice</button>');
    const form = host.querySelector("form")!;
    const field = host.querySelector("input")!;
    const submitter = host.querySelector<HTMLButtonElement>('[type="submit"]')!;
    const choice = host.querySelector<HTMLButtonElement>('[role="checkbox"]')!;
    let sends = 0;
    form.addEventListener("submit", (event) => { event.preventDefault(); sends += 1; });
    choice.click();
    field.value = "early"; field.dispatchEvent(new Event("input", { bubbles: true }));
    form.requestSubmit(submitter);
    const removed = part === "form" ? form : part === "field" ? field : submitter;
    const parent = removed.parentElement!;
    removed.remove(); parent.append(removed);
    await Promise.resolve();
    field.value = "server";
    hydrate(choice); hydrate(field);
    clock.drain(window);
    expect(heard).toEqual(["choice"]);
    expect(sends).toBe(part === "field" ? 1 : 0);
    expect(field.value).toBe(part === "submitter" ? "early" : "server");
  });

  it.each(["form", "submitter", "owner"] as const)("does not replay a held send after its %s becomes unavailable", (part) => {
    const clock = heldClock();
    const { host, window } = page('<form id="kept" method="post"><button type="submit">Send</button></form><form id="other"></form><button type="button" role="checkbox" form="kept">Choice</button>');
    const form = host.querySelector("form")!;
    const submitter = host.querySelector<HTMLButtonElement>('[type="submit"]')!;
    const choice = host.querySelector<HTMLButtonElement>('[role="checkbox"]')!;
    let sends = 0;
    form.addEventListener("submit", (event) => { event.preventDefault(); sends += 1; });
    choice.click(); form.requestSubmit(submitter);
    if (part === "owner") submitter.setAttribute("form", "other");
    else (part === "form" ? form : submitter).setAttribute("aria-disabled", "true");
    hydrate(choice);
    clock.drain(window);
    expect(sends).toBe(0);
  });

  it("consumes Enter on an early button-checkbox so native keyboard handling cannot send twice", () => {
    const { host } = page('<form method="post"><button type="button" role="checkbox">Choice</button><button type="submit">Send</button></form>');
    const box = host.querySelector("button")!;
    let sent = 0;
    let keys = 0;
    host.querySelector("form")!.addEventListener("submit", (event) => { event.preventDefault(); sent += 1; });
    box.addEventListener("keydown", () => { keys += 1; });
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    box.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(keys).toBe(0);
    expect(sent).toBe(1);
  });

  it("ignores text and keyboard events whose target has no element methods", () => {
    const frame = document.createElement("iframe");
    document.body.append(frame); roots.push(frame);
    const owner = frame.contentWindow!;
    cleanups.push(keepEarlyInput(owner, EARLY_CONTROLS, EARLY_POINTS, EARLY_FIELDS, "html", EARLY_PATIENCE, EARLY_ANSWER, { nativeChoices: true }));
    owner.dispatchEvent(new Event("input"));
    owner.dispatchEvent(new Event("change"));
    owner.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    const text = owner.document.createTextNode("Text");
    owner.document.body.append(text);
    text.dispatchEvent(new Event("input", { bubbles: true }));
    text.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect((owner as EarlyInputWindow).__ouroEarlyInput ?? 0).toBe(0);
  });

  it.each(["#root", "html"])("applies an early cleared controlled field before sending its form under %s", async (scope) => {
    const frame = document.createElement("iframe");
    document.body.append(frame);
    roots.push(frame);
    const owner = frame.contentWindow!;
    const doc = owner.document;
    const sent: string[] = [];
    function Form() {
      const [value, setValue] = useState("initial");
      return createElement("form", { method: "post", onSubmit: (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); sent.push(value); } },
        createElement("input", { value, onChange: (event: ChangeEvent<HTMLInputElement>) => setValue(event.currentTarget.value) }),
        createElement("output", null, value || "empty"));
    }
    const form = createElement(Form);
    const tree = scope === "html"
      ? createElement("html", { lang: "en" }, createElement("head"), createElement("body", null, form))
      : createElement("div", { id: "root" }, form);
    doc.open(); doc.write(`<!doctype html>${renderToString(tree)}`); doc.close();
    cleanups.push(keepEarlyInput(owner, EARLY_CONTROLS, EARLY_POINTS, EARLY_FIELDS, scope, EARLY_PATIENCE, EARLY_ANSWER));
    const field = doc.querySelector("input")!;
    field.value = "";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    doc.querySelector("form")!.requestSubmit();
    expect(sent).toEqual([]);
    const root = hydrateRoot(scope === "html" ? doc : doc.querySelector("#root")!, scope === "html" ? tree : form);
    cleanups.push(() => root.unmount());
    await expect.poll(() => sent).toEqual([""]);
    expect(doc.querySelector("output")!.textContent).toBe("empty");
    expect(field.value).toBe("");
  });

  it("supersedes a last-mode press after its ready frame but before its replay task", async () => {
    const { host, heard } = page('<button data-name="first">First</button><button data-name="second">Second</button>', "#root", "last");
    const [first, second] = [...host.querySelectorAll("button")] as [HTMLButtonElement, HTMLButtonElement];
    first.click();
    hydrate(first);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      second.click();
      hydrate(second);
    }));
    await expect.poll(() => heard).toEqual(["second"]);
  });

  it("preserves a same-form choice already scheduled when a last-mode send replaces it", async () => {
    const { host, heard } = page('<form method="post"><button type="button" role="checkbox" data-name="choice">Choice</button><button type="submit" data-name="send">Send</button></form>', "#root", "last");
    host.querySelector("form")!.addEventListener("submit", (event) => event.preventDefault());
    const [choice, send] = [...host.querySelectorAll("button")] as [HTMLButtonElement, HTMLButtonElement];
    choice.click();
    hydrate(choice);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      send.click();
      hydrate(send);
    }));
    await expect.poll(() => heard).toEqual(["choice", "send"]);
  });

  it("installs only one coordinator and removes its listeners on cleanup", async () => {
    const { host, window, heard } = page('<button data-name="once">Once</button>');
    const original = window.__ouroEarlyStop;
    const stop = keepEarlyInput(window, EARLY_CONTROLS, EARLY_POINTS, EARLY_FIELDS, "#root", EARLY_PATIENCE, EARLY_ANSWER);
    cleanups.push(stop);
    expect(stop).toBe(original);
    const control = host.querySelector("button")!;
    control.click();
    hydrate(control);
    await expect.poll(() => heard).toEqual(["once"]);
    stop();
    control.click();
    expect(heard).toEqual(["once", "once"]);
  });

  it.each(["#root", "html"])("coalesces native radios by name and form under %s", async (scope) => {
    const { host, window } = page(
      '<form><input type="radio" name="one" value="a"/><input type="radio" name="one" value="b"/></form>' +
      '<form><input type="radio" name="one" value="other"/></form><input type="radio" value="unnamed"/>', scope,
    );
    const radios = [...host.querySelectorAll("input")];
    const values: string[] = [];
    for (const radio of radios) radio.addEventListener("change", () => values.push(radio.value));
    radios[0]!.click();
    radios[2]!.click();
    radios[3]!.click();
    radios[1]!.click();
    for (const radio of radios) hydrate(radio);
    await expect.poll(() => window.__ouroEarlyInput).toBe(0);
    expect(values).toEqual(["other", "unnamed", "b"]);
  });

  it("coalesces role radios only within their actual radiogroup", async () => {
    const { host, heard } = page(
      '<div role="radiogroup"><button type="button" role="radio" data-name="a">A</button><button type="button" role="radio" data-name="b">B</button></div>' +
      '<div role="radiogroup"><button type="button" role="radio" data-name="other">Other</button></div><button type="button" role="radio" data-name="loose">Loose</button>',
    );
    const [a, b, other, loose] = [...host.querySelectorAll("button")] as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement, HTMLButtonElement];
    a.click(); other.click(); loose.click(); b.click();
    for (const control of [a, b, other, loose]) hydrate(control);
    await expect.poll(() => heard).toEqual(["other", "loose", "b"]);
  });

  it("keeps a last-mode native send behind its own earlier choice", async () => {
    const { host, heard } = page('<form method="post"><button type="button" role="checkbox" data-name="choice">Choice</button><button type="submit" data-name="send">Send</button></form>', "#root", "last");
    const form = host.querySelector("form")!;
    form.addEventListener("submit", (event) => event.preventDefault());
    const [choice, send] = [...host.querySelectorAll("button")] as [HTMLButtonElement, HTMLButtonElement];
    choice.click(); send.click();
    hydrate(send);
    await frames();
    expect(heard).toEqual([]);
    hydrate(choice);
    await expect.poll(() => heard).toEqual(["choice", "send"]);
  });

  it("allows a native send when holding, text and point preservation are disabled", async () => {
    const { host, window } = page('<form method="post"><button type="button" role="checkbox">Choice</button><button type="submit">Send</button><input/></form><div data-ouro-slider-control></div>', "#root", "fifo", { holdFormSends: false, keepText: false, keepPoints: false });
    let sends = 0;
    host.querySelector("form")!.addEventListener("submit", (event) => { event.preventDefault(); sends += 1; });
    const buttons = host.querySelectorAll("button");
    buttons[0]!.click();
    const field = host.querySelector("input")!;
    field.value = "text";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    host.querySelector("[data-ouro-slider-control]")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    buttons[1]!.click();
    expect(sends).toBe(1);
    await expect.poll(() => window.__ouroEarlyInput).toBe(0);
  });

  it("drops text moved out of its root and restores a select's native value", async () => {
    const { host, window } = page('<input aria-label="Moved"/><select><option value="a">A</option><option value="b">B</option></select>');
    const field = host.querySelector("input")!;
    const select = host.querySelector("select")!;
    field.value = "early";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    select.value = "b";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    host.append(field);
    hydrate(field);
    hydrate(select);
    select.value = "a";
    await expect.poll(() => window.__ouroEarlyInput).toBe(0);
    expect(select.value).toBe("b");
  });

  it("drops a removed and reinserted control rather than delivering stale input", async () => {
    const { host, heard, window } = page('<button data-name="old">Old</button>');
    const control = host.querySelector("button")!;
    const parent = control.parentElement!;
    control.click();
    control.remove();
    parent.append(control);
    hydrate(control);
    await expect.poll(() => window.__ouroEarlyInput).toBe(0);
    expect(heard).toEqual([]);
  });

  it("rechecks the exact control between its ready frame and replay task", async () => {
    const { host, heard, window } = page('<button data-name="old">Old</button>');
    const control = host.querySelector("button")!;
    control.click();
    hydrate(control);
    requestAnimationFrame(() => requestAnimationFrame(() => control.setAttribute("aria-disabled", "true")));
    await expect.poll(() => window.__ouroEarlyInput).toBe(0);
    expect(heard).toEqual([]);
  });

  it("stops an asynchronous drag when its control is replaced", async () => {
    const { host, window } = page('<div data-ouro-slider-control></div>');
    const control = host.querySelector<HTMLElement>("[data-ouro-slider-control]")!;
    control.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 7 }));
    control.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 7, clientX: 20 }));
    control.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 7, clientX: 20 }));
    const parts: string[] = [];
    control.addEventListener("pointerdown", () => {
      parts.push("down");
      control.replaceWith(control.cloneNode());
    });
    control.addEventListener("pointermove", () => parts.push("move"));
    hydrate(control);
    await expect.poll(() => window.__ouroEarlyInput).toBe(0);
    expect(parts).toEqual(["down"]);
  });

  it("expires an outstanding form send without sending it", async () => {
    const { host, window } = page('<form method="post"><button type="button" role="checkbox">Choice</button></form>');
    const form = host.querySelector("form")!;
    let sends = 0;
    form.addEventListener("submit", (event) => { event.preventDefault(); sends += 1; });
    host.querySelector("button")!.click();
    form.requestSubmit();
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + EARLY_PATIENCE + 1);
    await expect.poll(() => window.__ouroEarlyInput).toBe(0);
    expect(sends).toBe(0);
  });

  it.each(["form", "submitter"])("drops a held send when its %s is removed", async (removed) => {
    const { host, window } = page('<form method="post"><button type="button" role="checkbox">Choice</button><button type="submit">Send</button><p>Unrelated</p></form>');
    const form = host.querySelector("form")!;
    const [choice, submitter] = [...form.querySelectorAll("button")] as [HTMLButtonElement, HTMLButtonElement];
    let sends = 0;
    form.addEventListener("submit", (event) => { event.preventDefault(); sends += 1; });
    choice.click();
    form.requestSubmit(submitter);
    form.requestSubmit(submitter);
    form.querySelector("p")!.remove();
    await nextFrame();
    (removed === "form" ? form : submitter).remove();
    hydrate(choice);
    await expect.poll(() => window.__ouroEarlyInput).toBe(0);
    expect(sends).toBe(0);
  });

  it("restores text before a native send with no explicit submitter", async () => {
    const { host, window } = page('<form method="post"><input aria-label="Text"/><p>Unrelated</p></form>');
    const form = host.querySelector("form")!;
    const field = host.querySelector("input")!;
    const submitted: string[] = [];
    const traces: string[] = [];
    window.__ouroEarlyTrace = (line) => traces.push(line);
    form.addEventListener("submit", (event) => { event.preventDefault(); submitted.push(field.value); });
    field.value = "early";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    form.requestSubmit();
    form.querySelector("p")!.remove();
    await nextFrame();
    expect(submitted).toEqual([]);
    hydrate(field);
    field.value = "";
    await expect.poll(() => submitted).toEqual(["early"]);
    expect(traces).toEqual(["kept text in Text is applied (replayed 1 time)"]);
  });

  it("traces an unlabelled field while leaving text in another live field alone", async () => {
    const { host, window } = page("<input/><textarea></textarea>");
    const field = host.querySelector("input")!;
    const other = host.querySelector("textarea")!;
    const traces: string[] = [];
    window.__ouroEarlyTrace = (line) => traces.push(line);
    field.value = "kept";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    other.value = "kept too";
    other.dispatchEvent(new Event("input", { bubbles: true }));
    hydrate(field);
    field.value = "newer";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    hydrate(other);
    await expect.poll(() => window.__ouroEarlyInput).toBe(0);
    expect(field.value).toBe("newer");
    expect(traces).toEqual(["kept text in textarea is applied (replayed 1 time)"]);
  });

  it("ignores post-hydration pointer parts and pointer events without an element target", async () => {
    const frame = document.createElement("iframe");
    document.body.append(frame);
    roots.push(frame);
    const owner = frame.contentWindow!;
    owner.document.body.innerHTML = '<button>Live</button><div data-ouro-slider-control></div>';
    cleanups.push(keepEarlyInput(owner, EARLY_CONTROLS, EARLY_POINTS, EARLY_FIELDS, "html", EARLY_PATIENCE, EARLY_ANSWER));
    const button = hydrate(owner.document.querySelector("button")!);
    const slider = hydrate(owner.document.querySelector("[data-ouro-slider-control]")!);
    let downs = 0;
    button.addEventListener("pointerdown", () => { downs += 1; });
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    owner.dispatchEvent(new Event("click"));
    owner.dispatchEvent(new PointerEvent("pointerdown"));
    slider.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    slider.setAttribute("aria-disabled", "true");
    slider.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    owner.dispatchEvent(new PointerEvent("pointercancel"));
    expect(downs).toBe(1);
    expect((owner as EarlyInputWindow).__ouroEarlyInput ?? 0).toBe(0);
  });

  it("leaves a native submit button in a swipe row to its form, not a drag", () => {
    const { host, window } = page('<form method="post"><div data-ouro="swipe-actions"><button type="submit">Send</button></div></form>');
    host.querySelector("form")!.addEventListener("submit", (event) => event.preventDefault());
    const button = host.querySelector("button")!;
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(window.__ouroEarlyInput ?? 0).toBe(0);
    button.click();
  });

  it.each(["#root", "html"])("lets Enter on an early button-checkbox send its form without toggling under %s", (scope) => {
    const { host, heard } = page('<form method="post"><button type="button" role="checkbox" data-name="choice">Choice</button><button type="submit">Send</button></form>', scope);
    let sends = 0;
    host.querySelector("form")!.addEventListener("submit", (event) => { event.preventDefault(); sends += 1; });
    const box = host.querySelector("button")!;
    box.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(sends).toBe(1);
    expect(heard).toEqual([]);
    hydrate(box);
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    host.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });

  it("does not fabricate a form send for an early button-checkbox without a submitter", () => {
    const { host, window } = page('<form><button type="button" role="checkbox">Choice</button></form><button type="button" role="checkbox">Outside</button>');
    for (const box of host.querySelectorAll("button")) box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(window.__ouroEarlyInput ?? 0).toBe(0);
  });

  it.each(["#root", "html"])("isolates an early interaction from React and document listeners under %s", async (scope) => {
    const frame = document.createElement("iframe");
    document.body.append(frame);
    roots.push(frame);
    const owner = frame.contentWindow!;
    const doc = owner.document;
    let presses = 0;
    let downs = 0;
    let reachedDocument = 0;
    const button = createElement("button", { onClick: () => { presses += 1; }, onPointerDown: () => { downs += 1; } }, "Menu");
    const tree = scope === "html"
      ? createElement("html", { lang: "en" }, createElement("head"), createElement("body", null, button))
      : createElement("div", { id: "root" }, button);
    doc.open();
    doc.write(`<!doctype html>${renderToString(tree)}`);
    doc.close();
    doc.addEventListener("click", () => { reachedDocument += 1; }, true);
    cleanups.push(keepEarlyInput(owner, EARLY_CONTROLS, EARLY_POINTS, EARLY_FIELDS, scope, EARLY_PATIENCE, EARLY_ANSWER));
    const control = doc.querySelector("button")!;
    control.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 7 }));
    control.click();
    expect(reachedDocument).toBe(0);
    const root = hydrateRoot(scope === "html" ? doc : doc.querySelector("#root")!, scope === "html" ? tree : button);
    cleanups.push(() => root.unmount());
    await expect.poll(() => presses).toBe(1);
    expect(downs).toBe(0);
    control.click();
    await expect.poll(() => presses).toBe(2);
    expect(reachedDocument).toBe(2);
  });

  it.each(["#root", "html"])("holds a keyboard or requestSubmit send only behind a same-form choice under %s", async (scope) => {
    const { host, window, heard } = page(
      '<form method="post"><button type="button" role="checkbox" data-name="choice">Choice</button><button type="submit" name="send" value="yes">Send</button></form>' +
      '<form method="post"><button type="submit">Other send</button></form>', scope,
    );
    const [form, other] = [...host.querySelectorAll("form")] as [HTMLFormElement, HTMLFormElement];
    const submitter = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
    let sentBy: HTMLElement | null = null;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      sentBy = event.submitter;
      heard.push("send");
    });
    other.addEventListener("submit", (event) => { event.preventDefault(); heard.push("other"); });
    const choice = form.querySelector<HTMLButtonElement>('[role="checkbox"]')!;
    choice.click();
    form.requestSubmit(submitter);
    expect(sentBy).toBeNull();
    // The unrelated native send is allowed, and makes older pending actions stale.
    other.requestSubmit();
    expect(heard).toEqual(["other"]);
    hydrate(choice);
    await expect.poll(() => window.__ouroEarlyInput).toBe(0);
    expect(heard).toEqual(["other", "choice", "send"]);
    expect(sentBy).toBe(submitter);
  });

  it.each(["#root", "html"])("preserves a native checkbox's visible choice and synchronizes it once under %s", async (scope) => {
    const { host } = page('<input type="checkbox" />', scope, "fifo", { nativeChoices: true });
    const box = host.querySelector("input")!;
    box.click();
    expect(box.checked).toBe(true);
    let changes = 0;
    box.addEventListener("change", () => { changes += 1; });
    hydrate(box);
    await expect.poll(() => changes).toBe(1);
    expect(box.checked).toBe(true);
  });

  it("escapes a script-closing scope in inline markup", () => {
    const script = earlyInputScript({ scope: '[data-name="</script><!--"]' });
    expect(script).not.toContain("</script>");
    expect(script).not.toContain("<!--");
  });

  it.each(["#root", "html"])("retains every stepper press under %s", async (scope) => {
    const { host, heard } = page('<button data-ouro-part="increment" data-name="count">Count</button>', scope);
    const control = host.querySelector("button")!;
    control.click();
    control.click();
    hydrate(control);
    await expect.poll(() => heard).toEqual(["count", "count"]);
  });

  it("coalesces a repeated choice at its latest position and restores every held look", async () => {
    const { host, heard } = page('<button data-name="first" style="opacity:0.5">First</button><button data-name="second">Second</button>');
    const [first, second] = [...host.querySelectorAll("button")] as [HTMLButtonElement, HTMLButtonElement];
    first.click();
    second.click();
    first.click();
    hydrate(first);
    hydrate(second);
    await expect.poll(() => heard).toEqual(["second", "first"]);
    await expect.poll(() => [getComputedStyle(first).opacity, getComputedStyle(second).opacity]).toEqual(["0.5", "1"]);
  });

  it("drops a retained control that becomes disabled before replay", async () => {
    const { host, heard, window } = page('<button data-name="choice">Choice</button>');
    const control = host.querySelector("button")!;
    control.click();
    control.setAttribute("aria-disabled", "true");
    hydrate(control);
    await expect.poll(() => window.__ouroEarlyInput).toBe(0);
    expect(heard).toEqual([]);
  });

  it("leaves a native form send alone when no choice in that form waits", () => {
    const { host } = page('<form method="post"><button type="submit">Send</button></form>');
    let sends = 0;
    host.querySelector("form")!.addEventListener("submit", (event) => {
      event.preventDefault();
      sends += 1;
    });
    host.querySelector("button")!.click();
    expect(sends).toBe(1);
  });

  it("keeps pointer parts away from handlers until a retained click is replayed", async () => {
    const { host, heard } = page('<button data-name="menu">Menu</button>');
    const control = host.querySelector("button")!;
    let downs = 0;
    control.addEventListener("pointerdown", () => { downs += 1; });
    control.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 7 }));
    hydrate(control);
    control.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 7 }));
    control.click();
    await expect.poll(() => heard).toEqual(["menu"]);
    expect(downs).toBe(0);
  });

  it("waits for the finger to lift even if a dragged control hydrates", async () => {
    const { host, window } = page('<div data-ouro-slider-control></div>');
    const control = host.querySelector<HTMLElement>("[data-ouro-slider-control]")!;
    control.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 7, clientX: 10 }));
    let downs = 0;
    control.addEventListener("pointerdown", () => { downs += 1; });
    hydrate(control);
    await frames();
    expect(downs).toBe(0);
    control.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 7, clientX: 30 }));
    control.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 7, clientX: 30 }));
    await expect.poll(() => downs).toBe(1);
    await expect.poll(() => window.__ouroEarlyInput).toBe(0);
  });

  it("replays each press in order in FIFO mode and never answers one twice", async () => {
    const { host, heard } = page('<button data-name="first">First</button><button data-name="second">Second</button>');
    const buttons = host.querySelectorAll<HTMLButtonElement>("button");
    const first = buttons[0]!;
    const second = buttons[1]!;
    first.click();
    second.click();
    hydrate(first);
    hydrate(second);
    await frames();
    expect(heard).toEqual(["first", "second"]);
    second.click();
    await frames();
    expect(heard).toEqual(["first", "second", "second"]);
  });

  it("keeps only the last press in last mode", async () => {
    const { host, heard } = page('<button data-name="first">First</button><button data-name="second">Second</button>', "#root", "last");
    const buttons = host.querySelectorAll<HTMLButtonElement>("button");
    const first = buttons[0]!;
    const second = buttons[1]!;
    first.click();
    second.click();
    hydrate(first);
    hydrate(second);
    await frames();
    expect(heard).toEqual(["second"]);
  });

  it.each(["#root", "html"])("drops a press when its exact control is replaced before hydration under %s", async (scope) => {
    const { host, heard } = page('<button data-name="old">Old</button>', scope);
    const old = host.querySelector("button")!;
    old.click();
    const replacement = old.cloneNode(true) as HTMLButtonElement;
    old.replaceWith(replacement);
    hydrate(replacement);
    await frames();
    expect(heard).toEqual([]);
  });

  it("holds a submit while a choice in that form is waiting, but not a choice outside it", async () => {
    const { host, heard } = page(
      '<form id="one" method="post"><button role="checkbox" data-name="choice">Choice</button><button type="submit" data-name="send">Send</button></form>' +
      '<form id="two" method="post"><button role="checkbox" data-name="outside-choice">Other choice</button></form>',
    );
    host.querySelectorAll("form").forEach((form) => form.addEventListener("submit", (event) => event.preventDefault()));
    const choice = host.querySelector<HTMLButtonElement>('[data-name="choice"]')!;
    const send = host.querySelector<HTMLButtonElement>('[data-name="send"]')!;
    choice.click();
    send.click();
    hydrate(choice);
    hydrate(send);
    await frames();
    expect(heard).toEqual(["choice", "send"]);
  });

  it.each(["#root", "html"])("keeps text and a pointer drag in the shared item under %s", async (scope) => {
    const { host, window } = page('<input data-name="field" /><div data-ouro-slider-control data-name="slider"></div>', scope);
    const field = host.querySelector("input")!;
    field.value = "early";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    const slider = host.querySelector<HTMLElement>("[data-ouro-slider-control]")!;
    slider.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 10, pointerType: "touch" }));
    slider.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 90, pointerType: "touch" }));
    slider.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: 90, pointerType: "touch" }));
    hydrate(field);
    hydrate(slider);
    await frames();
    expect(field.value).toBe("early");
    expect(window.__ouroEarlyInput).toBe(0);
  });

  it("uses the whole document scope for React Router", async () => {
    const { host, heard } = page('<button data-name="document">Document</button>', "html");
    const control = host.querySelector("button")!;
    control.click();
    hydrate(control);
    await frames();
    expect(heard).toEqual(["document"]);
  });

  it("serializes the head script with its scope and defaults", () => {
    const script = earlyInputScript();
    expect(script).toContain(JSON.stringify(EARLY_CONTROLS));
    expect(script).toContain(JSON.stringify(EARLY_FIELDS));
    expect(script).toContain(JSON.stringify(EARLY_POINTS));
    expect(script).toContain(`,${EARLY_PATIENCE},${EARLY_ANSWER},`);
    expect(script).toContain('"mode":"fifo"');
  });
});
