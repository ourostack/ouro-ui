import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, useState, type ChangeEvent, type FormEvent } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { EARLY_ANSWER, EARLY_CONTROLS, EARLY_FIELDS, EARLY_PATIENCE, EARLY_POINTS, keepEarlyInput, earlyInputScript, makeEarlyInputScript, type EarlyInputOptions, type EarlyInputWindow } from "./early-input";

const roots: HTMLElement[] = [];
const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  for (const root of roots.splice(0)) root.remove();
  vi.restoreAllMocks();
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
    const stop = keepEarlyInput(window, EARLY_CONTROLS, EARLY_POINTS, EARLY_FIELDS, "#root", EARLY_PATIENCE, EARLY_ANSWER);
    expect(stop).toBe(window.__ouroEarlyStop);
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
    expect(earlyInputScript).toContain(JSON.stringify(EARLY_CONTROLS));
    expect(earlyInputScript).toContain(JSON.stringify(EARLY_FIELDS));
    expect(earlyInputScript).toContain(JSON.stringify(EARLY_POINTS));
    expect(earlyInputScript).toContain(`,${EARLY_PATIENCE},${EARLY_ANSWER},`);
    expect(earlyInputScript).toContain('"mode":"fifo"');
  });
});
