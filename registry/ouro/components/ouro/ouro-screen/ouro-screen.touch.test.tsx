import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands } from "vitest/browser";
import { OuroScreen } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

it("sends a real touch on the screen button as a pointer press", async () => {
  const tree: ComposedNode = { id: "save", component: "Screen.Button", props: { label: "Save", size: "sm" }, children: [] };
  const onEvent = vi.fn(() => tree);
  const host = document.createElement("div");
  host.style.padding = "40px";
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<OuroScreen catalog={screenCatalog()} tree={tree} onEvent={onEvent} onProblems={() => {}} />));
    expect(matchMedia("(pointer: coarse)").matches).toBe(true);
    await commands.tap('[data-ouro-screen-node="save"]');
    await expect.poll(() => onEvent.mock.calls.length).toBe(1);
    expect(onEvent).toHaveBeenCalledWith({ id: "save", event: "press", origin: "pointer" });
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("chooses a main page by touch before the app answers, with a 44px target for each tab", async () => {
  const tree: ComposedNode = {
    id: "main", component: "Screen.TabView", props: { label: "Main", current: "feed" }, children: [
      { id: "feed", component: "Screen.Tab", props: { label: "Feed", icon: "chat" }, children: [{ id: "toilet", component: "Screen.Page", props: { title: "The Toilet" }, children: [] }] },
      { id: "me", component: "Screen.Tab", props: { label: "Me", icon: "person" }, children: [{ id: "mine", component: "Screen.Page", props: { title: "My page" }, children: [] }] },
    ],
  };
  const onEvent = vi.fn(() => new Promise<ComposedNode>(() => {}));
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<OuroScreen catalog={screenCatalog()} tree={tree} onEvent={onEvent} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />));
    for (const tab of host.querySelectorAll("[data-tab]")) {
      const box = tab.getBoundingClientRect();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await commands.tap('[data-tab="me"]');
    expect(host.querySelector('[data-tab="me"]')!.getAttribute("aria-current")).toBe("page");
    expect(host.querySelector<HTMLElement>('[data-tab-page="me"]')!.hidden).toBe(false);
    await expect.poll(() => onEvent.mock.calls.length).toBe(1);
    expect(onEvent).toHaveBeenCalledWith({ id: "main", event: "select", value: { tab: "me" }, origin: "pointer" });
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

describe("pulling a page down", () => {
  let cleanup = async () => {};
  afterEach(() => cleanup());

  const item = (id: number): ComposedNode => ({ id: `row-${id}`, component: "Screen.Item", props: { title: `Row ${id}` }, children: [] });
  const pageOf = (props: ComposedNode["props"] = {}, count = 3): ComposedNode => ({ id: "orders", component: "Screen.Page", props: { title: "Orders", refreshable: true, ...props }, children: Array.from({ length: count }, (_, id) => item(id)) });

  async function open(tree: ComposedNode) {
    const answers: (() => void)[] = [];
    const onEvent = vi.fn(() => new Promise<ComposedNode>((resolve) => answers.push(() => resolve(tree))));
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    cleanup = async () => {
      await act(async () => root.unmount());
      host.remove();
    };
    await act(async () => root.render(<OuroScreen catalog={screenCatalog()} tree={tree} onEvent={onEvent} onProblems={() => {}} />));
    const symbol = host.querySelector<HTMLElement>('[data-slot="ouro-screen-page-pull"]')!;
    const show = (next: ComposedNode) => act(async () => root.render(<OuroScreen catalog={screenCatalog()} tree={next} onEvent={onEvent} onProblems={() => {}} />));
    return { host, onEvent, symbol, show, answer: () => act(async () => answers.shift()!()), busy: () => host.querySelector('[data-ouro-part="refresh"]')!.getAttribute("aria-disabled") === "true" };
  }

  it("refreshes once, also when everything fits, and not again until the app has answered", async () => {
    const { onEvent, symbol, answer, busy } = await open(pageOf());
    expect(document.documentElement.scrollHeight).toBe(window.innerHeight);
    await commands.touchStep({ type: "touchStart", x: 200, y: 300 });
    await commands.touchStep({ type: "touchMove", x: 200, y: 320 });
    await commands.touchStep({ type: "touchMove", x: 200, y: 380 });
    expect(symbol.style.visibility).toBe("visible");
    expect(new DOMMatrix(getComputedStyle(symbol).transform).f).toBeGreaterThan(20);
    expect(symbol.hasAttribute("data-armed")).toBe(false);
    await commands.touchStep({ type: "touchMove", x: 200, y: 420 });
    expect(symbol.hasAttribute("data-armed")).toBe(true);
    expect(onEvent).not.toHaveBeenCalled();
    await commands.touchStep({ type: "touchEnd" });
    await expect.poll(busy).toBe(true);
    expect(onEvent.mock.calls).toEqual([[{ id: "orders", event: "refresh", origin: "pointer" }]]);
    await expect.poll(() => symbol.style.visibility).toBe("hidden");
    await commands.touchDrag({ from: [200, 300], to: [200, 480], steps: 6 });
    expect(symbol.style.visibility).toBe("hidden");
    await answer();
    expect(busy()).toBe(false);
    expect(onEvent).toHaveBeenCalledTimes(1);
  });

  it("goes back without refreshing when it is short, taken back, or joined by a second finger", async () => {
    const { host, onEvent, symbol } = await open(pageOf());
    await commands.touchDrag({ from: [200, 300], to: [200, 370], steps: 6 });
    await expect.poll(() => symbol.style.visibility).toBe("hidden");
    await commands.touchStep({ type: "touchStart", x: 200, y: 300 });
    await commands.touchStep({ type: "touchMove", x: 200, y: 440 });
    await commands.touchStep({ type: "touchMove", x: 200, y: 290 });
    await commands.touchStep({ type: "touchEnd" });
    await expect.poll(() => symbol.style.visibility).toBe("hidden");
    const target = host.querySelector('[data-slot="item"]')!;
    const finger = (identifier: number, clientY: number) => new Touch({ identifier, target, clientX: 200, clientY });
    const send = (type: string, touches: Touch[]) => target.dispatchEvent(new TouchEvent(type, { touches, bubbles: true, cancelable: true }));
    for (const ending of [() => send("touchstart", [finger(1, 440), finger(2, 200)]), () => send("touchcancel", [])]) {
      send("touchstart", [finger(1, 300)]);
      send("touchmove", [finger(1, 440)]);
      expect(symbol.style.visibility).toBe("visible");
      expect(symbol.hasAttribute("data-armed")).toBe(true);
      ending();
      expect(symbol.hasAttribute("data-armed")).toBe(false);
      send("touchmove", [finger(1, 640), finger(2, 400)]);
      expect(symbol.hasAttribute("data-armed")).toBe(false);
      send("touchend", []);
      await expect.poll(() => symbol.style.visibility).toBe("hidden");
    }
    expect(onEvent).not.toHaveBeenCalled();
  });

  it("follows a finger whose moves the browser no longer lets it cancel, without trying to", async () => {
    const { host, symbol } = await open(pageOf());
    const target = host.querySelector('[data-slot="item"]')!;
    const finger = (clientY: number) => new Touch({ identifier: 1, target, clientX: 200, clientY });
    for (const cancelable of [true, false]) {
      target.dispatchEvent(new TouchEvent("touchstart", { touches: [finger(300)], bubbles: true, cancelable: true }));
      const move = new TouchEvent("touchmove", { touches: [finger(440)], bubbles: true, cancelable });
      const cancel = vi.spyOn(move, "preventDefault");
      target.dispatchEvent(move);
      expect(cancel).toHaveBeenCalledTimes(cancelable ? 1 : 0);
      expect(symbol.hasAttribute("data-armed")).toBe(true);
      target.dispatchEvent(new TouchEvent("touchcancel", { bubbles: true }));
      await expect.poll(() => symbol.style.visibility).toBe("hidden");
    }
  });

  it("leaves a sideways touch, one the app handled, and one that starts lower in the page alone", async () => {
    const { host, onEvent, symbol } = await open(pageOf({}, 40));
    await commands.touchDrag({ from: [100, 300], to: [300, 330], steps: 6 });
    const target = host.querySelector('[data-slot="item"]')!;
    const own = (event: Event) => event.preventDefault();
    target.addEventListener("touchmove", own, { passive: false });
    await commands.touchDrag({ from: [200, 70], to: [200, 300], steps: 6 });
    target.removeEventListener("touchmove", own);
    window.scrollTo(0, 400);
    await commands.touchDrag({ from: [200, 300], to: [200, 480], steps: 6 });
    expect(symbol.style.visibility).toBe("");
    expect(onEvent).not.toHaveBeenCalled();
  });

  it("scrolls a scroller inside the page that is scrolled down, and pulls once that is at its top", async () => {
    const { host, onEvent, symbol } = await open(pageOf());
    const scroller = host.querySelector<HTMLElement>('[data-slot="item"]')!;
    scroller.style.cssText = "height: 200px; overflow-y: auto";
    scroller.append(Object.assign(document.createElement("div"), { style: "min-height: 900px; min-width: 10px" }));
    scroller.scrollTop = 300;
    await commands.touchDrag({ from: [200, 90], to: [200, 230], steps: 6 });
    expect(symbol.style.visibility).toBe("");
    scroller.scrollTop = 0;
    await commands.touchDrag({ from: [200, 90], to: [200, 230], steps: 6 });
    await expect.poll(() => onEvent.mock.calls.length).toBe(1);
  });

  it("leaves a finger that drags something in the page to that, also when the app takes it late", async () => {
    const { host, onEvent, symbol } = await open(pageOf());
    const handle = host.querySelector<HTMLElement>('[data-slot="item"]')!;
    handle.style.touchAction = "none";
    await commands.touchDrag({ from: [200, 70], to: [200, 300], steps: 6 });
    expect(symbol.style.visibility).toBe("");
    handle.style.touchAction = "pan-x pan-y";
    const late = (event: TouchEvent) => { if (event.touches[0]!.clientY > 200) event.preventDefault(); };
    handle.addEventListener("touchmove", late, { passive: false });
    await commands.touchStep({ type: "touchStart", x: 200, y: 70 });
    await commands.touchStep({ type: "touchMove", x: 200, y: 180 });
    expect(symbol.hasAttribute("data-armed")).toBe(true);
    await commands.touchStep({ type: "touchMove", x: 200, y: 300 });
    expect(symbol.hasAttribute("data-armed")).toBe(false);
    await commands.touchStep({ type: "touchEnd" });
    await expect.poll(() => symbol.style.visibility).toBe("hidden");
    expect(onEvent).not.toHaveBeenCalled();
  });

  it("lets a person who has zoomed in move around the page", async () => {
    const { onEvent, symbol } = await open(pageOf());
    const scale = vi.spyOn(window.visualViewport!, "scale", "get").mockReturnValue(2);
    try {
      await commands.touchDrag({ from: [200, 300], to: [200, 480], steps: 6 });
    } finally {
      scale.mockRestore();
    }
    expect(symbol.style.visibility).toBe("");
    expect(onEvent).not.toHaveBeenCalled();
  });

  it("ends with its finger also when an update takes away the row it started on", async () => {
    const { host, onEvent, symbol } = await open(pageOf());
    for (const [ending, refreshes] of [["touchcancel", 0], ["touchend", 1]] as const) {
      const target = host.querySelector('[data-slot="item"]')!.appendChild(document.createElement("span"));
      const send = (type: string, touches: Touch[]) => target.dispatchEvent(new TouchEvent(type, { touches, bubbles: true, cancelable: true }));
      const finger = (clientY: number) => new Touch({ identifier: 1, target, clientX: 200, clientY });
      send("touchstart", [finger(300)]);
      send("touchmove", [finger(440)]);
      expect(symbol.hasAttribute("data-armed")).toBe(true);
      target.remove();
      send(ending, []);
      expect(symbol.hasAttribute("data-armed")).toBe(false);
      await expect.poll(() => symbol.style.visibility).toBe("hidden");
      expect(onEvent).toHaveBeenCalledTimes(refreshes);
    }
  });

  it("follows a page that starts or stops being refreshable, also under a finger", async () => {
    const { host, onEvent, show, answer } = await open(pageOf({ refreshable: false }));
    await show(pageOf());
    const target = host.querySelector('[data-slot="item"]')!;
    const send = (type: string, clientY: number) => target.dispatchEvent(new TouchEvent(type, { touches: type === "touchend" ? [] : [new Touch({ identifier: 1, target, clientX: 200, clientY })], bubbles: true, cancelable: true }));
    const pull = () => {
      send("touchstart", 300);
      send("touchmove", 440);
    };
    pull();
    expect(host.querySelector('[data-slot="ouro-screen-page-pull"]')!.hasAttribute("data-armed")).toBe(true);
    send("touchend", 440);
    await expect.poll(() => onEvent.mock.calls.length).toBe(1);
    await answer();
    pull();
    await show(pageOf({ refreshable: false }));
    const said: string[] = [];
    const status = host.querySelector('[role="status"]')!;
    const heard = new MutationObserver(() => said.push(status.textContent!));
    heard.observe(status, { childList: true, characterData: true, subtree: true });
    await act(async () => send("touchend", 440));
    heard.disconnect();
    expect(said).toEqual([]);
    expect(onEvent).toHaveBeenCalledTimes(1);
  });

  it("sends nothing on a page that can't be refreshed", async () => {
    const { onEvent, symbol } = await open(pageOf({ refreshable: false }));
    expect(symbol).toBeNull();
    await commands.touchDrag({ from: [200, 300], to: [200, 480], steps: 6 });
    expect(onEvent).not.toHaveBeenCalled();
  });
});
