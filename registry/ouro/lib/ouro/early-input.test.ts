import { afterEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { EARLY_ANSWER, EARLY_CONTROLS, EARLY_FIELDS, EARLY_PATIENCE, EARLY_POINTS, keepEarlyInput, earlyInputScript, makeEarlyInputScript, type EarlyInputOptions, type EarlyInputWindow } from "./early-input";

const roots: HTMLElement[] = [];
const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  for (const root of roots.splice(0)) root.remove();
});

function page(html: string, scope = "#root", mode: "last" | "fifo" = "fifo", options: EarlyInputOptions = {}) {
  const host = document.createElement("div");
  host.innerHTML = scope === "#root" ? `<div id="root">${html}</div>` : html;
  document.body.append(host);
  roots.push(host);
  const heard: string[] = [];
  for (const node of host.querySelectorAll<HTMLElement>("[data-name]")) {
    node.addEventListener("click", () => heard.push(node.dataset.name!));
  }
  const window = { document: host, matchMedia: () => ({ matches: true }) } as unknown as EarlyInputWindow;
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

describe("early-input", () => {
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
    const script = makeEarlyInputScript({ scope: '[data-name="</script><!--"]' });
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

  it("drops a press when its exact control is replaced before hydration", async () => {
    const { host, heard } = page('<button data-name="old">Old</button>');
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

  it("keeps text and a pointer drag in the shared item", async () => {
    const { host, window } = page('<input data-name="field" /><div data-ouro-slider-control data-name="slider"></div>');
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
    expect(earlyInputScript).toContain(JSON.stringify(EARLY_CONTROLS));
    expect(earlyInputScript).toContain(JSON.stringify(EARLY_FIELDS));
    expect(earlyInputScript).toContain(JSON.stringify(EARLY_POINTS));
    expect(earlyInputScript).toContain(`,${EARLY_PATIENCE},${EARLY_ANSWER},`);
    expect(earlyInputScript).toContain('"mode":"fifo"');
  });
});
