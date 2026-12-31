import { afterEach, describe, expect, it } from "vitest";
import { EARLY_ANSWER, EARLY_CONTROLS, EARLY_FIELDS, EARLY_PATIENCE, EARLY_POINTS, keepEarlyInput, earlyInputScript, type EarlyInputWindow } from "./early-input";

const roots: HTMLElement[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) root.remove();
});

function page(html: string, scope = "#root", mode: "last" | "fifo" = "fifo") {
  const host = document.createElement("div");
  host.innerHTML = scope === "#root" ? `<div id="root">${html}</div>` : html;
  document.body.append(host);
  roots.push(host);
  const heard: string[] = [];
  for (const node of host.querySelectorAll<HTMLElement>("[data-name]")) {
    node.addEventListener("click", () => heard.push(node.dataset.name!));
  }
  const window = { document: host, matchMedia: () => ({ matches: true }) } as unknown as EarlyInputWindow;
  keepEarlyInput(window, EARLY_CONTROLS, EARLY_POINTS, EARLY_FIELDS, scope, EARLY_PATIENCE, EARLY_ANSWER, {
    mode,
  });
  return { window, heard, host };
}

const hydrate = <T extends Element>(node: T): T => Object.assign(node, { "__reactFiber$test": {} });
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
const frames = async (count = 8) => {
  for (let index = 0; index < count; index += 1) await nextFrame();
};

describe("early-input", () => {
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
