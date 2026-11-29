import { memo, StrictMode, useRef, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { AgentChange, type AgentChangeReceipt } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { AgentChangeTarget } from "@/registry/ouro/components/ouro/agent-change/agent-change-parts";
import { completeScrollTarget, fillsVisibleArea, releaseScroll, restoreScrollPadding, sameSettingValue, scrollNext, scrollTarget, type ScrollQueue } from "@/registry/ouro/components/ouro/agent-change/agent-change-styles";
import { Select } from "@/registry/ouro/components/ouro/select/select";
import { Slider } from "@/registry/ouro/components/ouro/slider/slider";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { AFTER_ACTION_MS, announce } from "@/registry/ouro/lib/ouro/announce";
import { OuroProvider } from "@/registry/ouro/lib/ouro/ouro-provider";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";
import { measureTextContrast } from "@/registry/ouro/lib/ouro/testing/axe";
import { watchLayoutReads } from "@/registry/ouro/lib/ouro/testing/layout-reads";
import { expectMotion, parseDuration } from "@/registry/ouro/lib/ouro/testing/motion";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const roots: Root[] = [];
const hosts: HTMLElement[] = [];
const observers: ControlledIntersectionObserver[] = [];

class ControlledIntersectionObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = "0px";
  readonly scrollMargin = "0px";
  readonly thresholds = [0];
  target: Element | undefined;
  disconnected = false;
  observations = 0;

  constructor(private readonly callback: IntersectionObserverCallback) {
    observers.push(this);
  }

  observe(target: Element): void {
    this.observations += 1;
    this.target = target;
  }

  unobserve(): void {}

  disconnect(): void {
    this.disconnected = true;
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  notify(isIntersecting: boolean, target: Element = this.target!): void {
    this.notifySequence([isIntersecting], target);
  }

  notifySequence(states: boolean[], target: Element = this.target!): void {
    const rect = new DOMRectReadOnly(0, 0, 100, 40);
    this.callback(states.map((isIntersecting) => ({
      time: performance.now(),
      target,
      rootBounds: null,
      boundingClientRect: rect,
      intersectionRect: rect,
      intersectionRatio: isIntersecting ? 1 : 0,
      isIntersecting,
    })), this);
  }

  reveal(): void {
    this.notify(true);
  }

  revealPartially(): void {
    const bounds = new DOMRectReadOnly(0, 0, 100, 40);
    this.callback([{
      time: performance.now(),
      target: this.target!,
      rootBounds: new DOMRectReadOnly(0, 0, 200, 200),
      boundingClientRect: bounds,
      intersectionRect: new DOMRectReadOnly(0, 0, 100, 1),
      intersectionRatio: 1 / 40,
      isIntersecting: true,
    }], this);
  }
}

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(() => root.render(node));
  return {
    host,
    rerender: (next: ReactNode) => act(() => root.render(next)),
  };
}

const receipt: AgentChangeReceipt = {
  id: "change-1",
  summary: "Turned on agent chat",
  by: "Your agent",
  targets: ["agent-chat"],
};

function Pane({ change, after = true, onDismiss = () => {}, onUndo }: {
  change: AgentChangeReceipt | null;
  after?: boolean;
  onDismiss?: () => void;
  onUndo?: () => void;
}) {
  return (
    <AgentChange change={change} onDismiss={onDismiss} onUndo={onUndo} showingLabel={change === null ? undefined : `Showing: ${change.summary}`}>
      <AgentChangeTarget name="agent-chat" before={false} after={after}>
        {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={() => {}} />}
      </AgentChangeTarget>
    </AgentChange>
  );
}

function makeScrollQueue(target: HTMLElement, start: (hidden: boolean) => void): ScrollQueue {
  const receipt = document.createElement("div");
  target.before(receipt);
  return {
    token: Symbol(),
    receipt,
    pending: new Map([[target, start]]),
    completed: new Set(),
    padding: new Map(),
    current: null,
    reduced: false,
    finish: () => {},
  };
}

function scrollFixture(overflow: string, width: number, height: number) {
  const scroller = document.createElement("div");
  Object.assign(scroller.style, {
    position: "fixed",
    left: "0",
    top: "0",
    width: "100px",
    height: "100px",
    overflow,
  });
  const content = document.createElement("div");
  Object.assign(content.style, { width: `${width}px`, height: `${height}px` });
  const targets = Array.from({ length: 3 }, () => {
    const target = document.createElement("div");
    Object.assign(target.style, { width: "20px", height: "20px" });
    content.append(target);
    return target;
  });
  scroller.append(content);
  document.body.append(scroller);
  hosts.push(scroller);
  return { scroller, targets };
}

function visibilityEntry(target: HTMLElement, clips: HTMLElement[], root = new DOMRectReadOnly(0, 0, 500, 500)): IntersectionObserverEntry {
  const bounds = target.getBoundingClientRect();
  const rects = [root, ...clips.map((clip) => clip.getBoundingClientRect())];
  const left = Math.max(bounds.left, ...rects.map((rect) => rect.left));
  const top = Math.max(bounds.top, ...rects.map((rect) => rect.top));
  const right = Math.min(bounds.right, ...rects.map((rect) => rect.right));
  const bottom = Math.min(bounds.bottom, ...rects.map((rect) => rect.bottom));
  const intersection = new DOMRectReadOnly(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
  return {
    time: performance.now(),
    target,
    rootBounds: root,
    boundingClientRect: bounds,
    intersectionRect: intersection,
    intersectionRatio: bounds.width * bounds.height === 0 ? 0 : (intersection.width * intersection.height) / (bounds.width * bounds.height),
    isIntersecting: true,
  };
}

beforeEach(() => {
  observers.length = 0;
  vi.stubGlobal("IntersectionObserver", ControlledIntersectionObserver);
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
});

afterEach(async () => {
  await act(() => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

describe("AgentChange", () => {
  it("tells the app when the person dismisses the receipt", async () => {
    const dismiss = vi.fn();
    await render(<Pane change={receipt} onDismiss={dismiss} />);
    await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
    expect(dismiss).toHaveBeenCalledWith("dismiss");
  });

  it.each(["Dismiss", "Undo"])("hands focus to the changed setting rather than an earlier unrelated setting after %s", async (action) => {
    function Settings() {
      const [change, setChange] = useState<AgentChangeReceipt | null>(receipt);
      return (
        <AgentChange change={change} onDismiss={() => setChange(null)} onUndo={() => setChange(null)}>
          <Switch label="Suggestions" defaultChecked />
          <AgentChangeTarget name="agent-chat" before={false} after={true}>
            {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={() => {}} />}
          </AgentChangeTarget>
        </AgentChange>
      );
    }

    await render(<Settings />);
    await act(() => observers[0]!.reveal());
    await expect.element(page.getByRole("switch", { name: "Agent chat" })).toBeChecked();
    await userEvent.click(page.getByRole("button", { name: action }));
    await expect.element(page.getByRole("switch", { name: "Agent chat" })).toHaveFocus();
  });

  it.each(["Dismiss", "Undo"])("brings the changed setting back into view when keyboard focus reaches %s", async (action) => {
    const view = await render(<Pane change={receipt} onUndo={() => {}} />);
    await act(() => observers[0]!.reveal());
    await expect.element(page.getByRole("switch", { name: "Agent chat" })).toBeChecked();
    await expect.poll(() => view.host.querySelector(".sticky")?.textContent?.startsWith(receipt.summary)).toBe(true);
    const target = view.host.querySelector('[data-ouro-part="highlight"]')?.parentElement;
    expect(target).toBeInstanceOf(HTMLElement);
    const beforeReceipt = document.createElement("button");
    view.host.prepend(beforeReceipt);
    await act(() => beforeReceipt.focus());
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    await pressTab();
    if (action === "Dismiss") await pressTab();
    await expect.poll(() => scroll.mock.contexts.includes(target!)).toBe(true);
    await expect.element(page.getByRole("button", { name: action })).toHaveFocus();
  });

  it.each(["top", "left", "width", "height"] as const)("waits for a focus-driven change in %s to settle before bringing the setting into view", async (dimension) => {
    const view = await render(<Pane change={receipt} onUndo={() => {}} />);
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.querySelector(".sticky")?.textContent?.startsWith(receipt.summary)).toBe(true);
    const target = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!.parentElement!;
    const bounds = { top: 100, left: 0, width: 100, height: 40 };
    vi.spyOn(target, "getBoundingClientRect").mockImplementation(() => new DOMRect(bounds.left, bounds.top, bounds.width, bounds.height));
    const beforeReceipt = document.createElement("button");
    view.host.prepend(beforeReceipt);
    await act(() => beforeReceipt.focus());
    const callbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    await pressTab();
    await expect.element(page.getByRole("button", { name: "Undo" })).toHaveFocus();
    callbacks[0]!(performance.now());
    expect(scroll).not.toHaveBeenCalled();
    bounds[dimension] += 10;
    callbacks[1]!(performance.now());
    callbacks[2]!(performance.now());
    expect(scroll).not.toHaveBeenCalled();
    callbacks[3]!(performance.now());
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("waits for the replacement target to settle if the earlier one becomes hidden during focus scrolling", async () => {
    const view = await render(
      <AgentChange change={{ ...receipt, targets: ["one", "two"] }} onDismiss={() => {}} showingLabel="Showing changes">
        <AgentChangeTarget name="one" before={false} after={true}>{(value) => <span data-testid="one">{String(value)}</span>}</AgentChangeTarget>
        <AgentChangeTarget name="two" before={false} after={true}>{(value) => <span data-testid="two">{String(value)}</span>}</AgentChangeTarget>
      </AgentChange>,
    );
    await act(() => observers[0]!.reveal());
    await expect.poll(() => observers[1]!.target).toBeDefined();
    await act(() => observers[1]!.reveal());
    await expect.poll(() => view.host.querySelector(".sticky")?.textContent?.startsWith(receipt.summary)).toBe(true);
    const first = view.host.querySelector<HTMLElement>('[data-testid="one"]')!.parentElement!.parentElement!;
    const second = view.host.querySelector<HTMLElement>('[data-testid="two"]')!.parentElement!.parentElement!;
    vi.spyOn(first, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 100, 40));
    vi.spyOn(second, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 100, 40));
    const beforeReceipt = document.createElement("button");
    view.host.prepend(beforeReceipt);
    await act(() => beforeReceipt.focus());
    const callbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    await pressTab();
    callbacks[0]!(performance.now());
    second.style.display = "none";
    callbacks[1]!(performance.now());
    callbacks[2]!(performance.now());
    expect(scroll).not.toHaveBeenCalled();
    callbacks[3]!(performance.now());
    expect(scroll.mock.contexts).toEqual([first]);
  });

  it("reschedules a pending scroll when keyboard focus moves to another receipt action", async () => {
    const view = await render(<Pane change={receipt} onUndo={() => {}} />);
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.querySelector(".sticky")?.textContent?.startsWith(receipt.summary)).toBe(true);
    const beforeReceipt = document.createElement("button");
    view.host.prepend(beforeReceipt);
    await act(() => beforeReceipt.focus());
    const callbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    await pressTab();
    await pressTab();
    await expect.element(page.getByRole("button", { name: "Dismiss" })).toHaveFocus();
    callbacks[0]!(performance.now());
    expect(scroll).not.toHaveBeenCalled();
    callbacks[1]!(performance.now());
    callbacks[2]!(performance.now());
    expect(scroll).not.toHaveBeenCalled();
    callbacks[3]!(performance.now());
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("brings the setting into view when focus moves from a pointer-focused action to the keyboard", async () => {
    const view = await render(<Pane change={receipt} onUndo={() => {}} />);
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.querySelector(".sticky")?.textContent?.startsWith(receipt.summary)).toBe(true);
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    await userEvent.click(page.getByRole("button", { name: "Undo" }));
    await pressTab();
    await expect.element(page.getByRole("button", { name: "Dismiss" })).toHaveFocus();
    await expect.poll(() => scroll.mock.calls.length).toBe(1);
  });

  it("cancels a pending keyboard scroll when a pointer takes focus inside the receipt", async () => {
    const view = await render(<Pane change={receipt} onUndo={() => {}} />);
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.querySelector(".sticky")?.textContent?.startsWith(receipt.summary)).toBe(true);
    const beforeReceipt = document.createElement("button");
    view.host.prepend(beforeReceipt);
    await act(() => beforeReceipt.focus());
    const callbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    await pressTab();
    await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
    await expect.element(page.getByRole("button", { name: "Dismiss" })).toHaveFocus();
    callbacks[0]!(performance.now());
    expect(scroll).not.toHaveBeenCalled();
  });

  it("does not reuse a pending scroll after focus leaves and returns to the receipt", async () => {
    const view = await render(<Pane change={receipt} />);
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.querySelector(".sticky")?.textContent?.startsWith(receipt.summary)).toBe(true);
    const beforeReceipt = document.createElement("button");
    view.host.prepend(beforeReceipt);
    await act(() => beforeReceipt.focus());
    const callbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    await pressTab();
    await act(() => beforeReceipt.focus());
    await pressTab();
    await expect.element(page.getByRole("button", { name: "Dismiss" })).toHaveFocus();
    callbacks[0]!(performance.now());
    expect(scroll).not.toHaveBeenCalled();
    callbacks[1]!(performance.now());
    callbacks[2]!(performance.now());
    callbacks[3]!(performance.now());
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("brings the setting being replayed into view when the receipt gains keyboard focus", async () => {
    const view = await render(<Pane change={receipt} />);
    const target = view.host.querySelector('[data-ouro-part="highlight"]')!.parentElement!;
    const beforeReceipt = document.createElement("button");
    view.host.prepend(beforeReceipt);
    await act(() => beforeReceipt.focus());
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    await pressTab();
    await expect.poll(() => scroll.mock.contexts.includes(target)).toBe(true);
    await expect.element(page.getByRole("button", { name: "Dismiss" })).toHaveFocus();
  });

  it("brings the last completed setting into view when the receipt gains keyboard focus", async () => {
    const view = await render(
      <AgentChange change={{ ...receipt, targets: ["one", "two"] }} onDismiss={() => {}} showingLabel="Showing changes">
        <AgentChangeTarget name="one" before={false} after={true}>{(value) => <span data-testid="one">{String(value)}</span>}</AgentChangeTarget>
        <AgentChangeTarget name="two" before={false} after={true}>{(value) => <span data-testid="two">{String(value)}</span>}</AgentChangeTarget>
      </AgentChange>,
    );
    await act(() => observers[0]!.reveal());
    await expect.poll(() => observers[1]!.target).toBeDefined();
    await act(() => observers[1]!.reveal());
    await expect.poll(() => view.host.querySelector(".sticky")?.textContent?.startsWith(receipt.summary)).toBe(true);
    const first = view.host.querySelector('[data-testid="one"]')!.parentElement!.parentElement!;
    const second = view.host.querySelector('[data-testid="two"]')!.parentElement!.parentElement!;
    const beforeReceipt = document.createElement("button");
    view.host.prepend(beforeReceipt);
    await act(() => beforeReceipt.focus());
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    await pressTab();
    await expect.poll(() => scroll.mock.contexts.includes(second)).toBe(true);
    expect(scroll.mock.contexts).not.toContain(first);
  });

  it("does not scroll a changed setting when the receipt is pointer-focused", async () => {
    const view = await render(<Pane change={receipt} />);
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.querySelector(".sticky")?.textContent?.startsWith(receipt.summary)).toBe(true);
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    expect(scroll).not.toHaveBeenCalled();
  });

  it("keeps a receipt without registered settings focusable without scrolling", async () => {
    const view = await render(<AgentChange change={receipt} onDismiss={() => {}}>Settings</AgentChange>);
    const beforeReceipt = document.createElement("button");
    view.host.prepend(beforeReceipt);
    await act(() => beforeReceipt.focus());
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    await pressTab();
    await expect.element(page.getByRole("button", { name: "Dismiss" })).toHaveFocus();
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    expect(scroll).not.toHaveBeenCalled();
  });

  it("does not scroll a receipt after keyboard focus has left it", async () => {
    const view = await render(<Pane change={receipt} />);
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.querySelector(".sticky")?.textContent?.startsWith(receipt.summary)).toBe(true);
    const beforeReceipt = document.createElement("button");
    view.host.prepend(beforeReceipt);
    const elsewhere = document.createElement("button");
    view.host.append(elsewhere);
    await act(() => beforeReceipt.focus());
    const callbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    await pressTab();
    await expect.element(page.getByRole("button", { name: "Dismiss" })).toHaveFocus();
    expect(callbacks).toHaveLength(1);
    await act(() => elsewhere.focus());
    callbacks[0]!(performance.now());
    expect(scroll).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(elsewhere);
  });

  it("cancels the focus scroll if an outside listener stops the blur event", async () => {
    const view = await render(<Pane change={receipt} />);
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.querySelector(".sticky")?.textContent?.startsWith(receipt.summary)).toBe(true);
    const beforeReceipt = document.createElement("button");
    const elsewhere = document.createElement("button");
    view.host.prepend(beforeReceipt);
    view.host.append(elsewhere);
    await act(() => beforeReceipt.focus());
    const callbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    await pressTab();
    await expect.element(page.getByRole("button", { name: "Dismiss" })).toHaveFocus();
    const stopBlur = (event: FocusEvent) => event.stopPropagation();
    document.addEventListener("focusout", stopBlur, { capture: true, once: true });
    try {
      await act(() => elsewhere.focus());
    } finally {
      document.removeEventListener("focusout", stopBlur, true);
    }
    expect(document.activeElement).toBe(elsewhere);
    callbacks[0]!(performance.now());
    expect(callbacks).toHaveLength(1);
  });

  it("does not reuse a focus scroll if an outside listener stops the return focus event", async () => {
    const view = await render(<Pane change={receipt} />);
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.querySelector(".sticky")?.textContent?.startsWith(receipt.summary)).toBe(true);
    const beforeReceipt = document.createElement("button");
    view.host.prepend(beforeReceipt);
    await act(() => beforeReceipt.focus());
    const callbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    await pressTab();
    const dismiss = page.getByRole("button", { name: "Dismiss" });
    await expect.element(dismiss).toHaveFocus();
    await act(() => beforeReceipt.focus());
    const stopFocus = (event: FocusEvent) => event.stopPropagation();
    document.addEventListener("focusin", stopFocus, { capture: true, once: true });
    try {
      await act(() => view.host.querySelector<HTMLButtonElement>('[data-ouro-part="dismiss"]')!.focus());
    } finally {
      document.removeEventListener("focusin", stopFocus, true);
    }
    await expect.element(dismiss).toHaveFocus();
    callbacks[0]!(performance.now());
    expect(callbacks).toHaveLength(1);
  });

  it("does not scroll a receipt removed before its focus frame", async () => {
    const view = await render(<Pane change={receipt} />);
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.querySelector(".sticky")?.textContent?.startsWith(receipt.summary)).toBe(true);
    const beforeReceipt = document.createElement("button");
    view.host.prepend(beforeReceipt);
    await act(() => beforeReceipt.focus());
    const callbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    await pressTab();
    await expect.element(page.getByRole("button", { name: "Dismiss" })).toHaveFocus();
    expect(callbacks).toHaveLength(1);
    await view.rerender(<Pane change={null} />);
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    callbacks[0]!(performance.now());
    expect(callbacks).toHaveLength(1);
    expect(scroll).not.toHaveBeenCalled();
  });

  it("does not scroll an old setting when its receipt is replaced before the focus frame", async () => {
    const view = await render(<Pane change={receipt} />);
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.querySelector(".sticky")?.textContent?.startsWith(receipt.summary)).toBe(true);
    const beforeReceipt = document.createElement("button");
    view.host.prepend(beforeReceipt);
    await act(() => beforeReceipt.focus());
    const callbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    await pressTab();
    await expect.element(page.getByRole("button", { name: "Dismiss" })).toHaveFocus();
    expect(callbacks).toHaveLength(1);
    await view.rerender(<Pane change={{ ...receipt, id: "replacement", targets: [] }} />);
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    const scheduled = callbacks.length;
    callbacks[0]!(performance.now());
    expect(callbacks).toHaveLength(scheduled);
    expect(scroll).not.toHaveBeenCalled();
  });

  it.each(["display", "visibility"] as const)("does not scroll a changed setting hidden by %s before receipt focus", async (hiddenBy) => {
    const view = await render(<Pane change={receipt} />);
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.querySelector(".sticky")?.textContent?.startsWith(receipt.summary)).toBe(true);
    const target = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!.parentElement!;
    if (hiddenBy === "display") target.style.display = "none";
    else target.style.visibility = "hidden";
    const beforeReceipt = document.createElement("button");
    view.host.prepend(beforeReceipt);
    await act(() => beforeReceipt.focus());
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();
    await pressTab();
    await expect.element(page.getByRole("button", { name: "Dismiss" })).toHaveFocus();
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    expect(scroll).not.toHaveBeenCalled();
  });

  it("hands focus to a changed Select after its receipt is dismissed", async () => {
    function Settings() {
      const [change, setChange] = useState<AgentChangeReceipt | null>({ ...receipt, targets: ["notifications"] });
      return (
        <AgentChange change={change} onDismiss={() => setChange(null)}>
          <Switch label="Suggestions" defaultChecked />
          <AgentChangeTarget name="notifications" before="quiet" after="loud">
            {(value) => <Select label="Notifications" value={value} onValueChange={() => {}} options={[{ value: "quiet", label: "Quiet" }, { value: "loud", label: "Loud" }]} />}
          </AgentChangeTarget>
        </AgentChange>
      );
    }

    await render(<Settings />);
    await act(() => observers[0]!.reveal());
    const control = page.getByRole("combobox", { name: "Notifications" });
    await expect.element(control).toHaveTextContent("Loud");
    await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
    await expect.element(control).toHaveFocus();
  });

  it("hands focus to a changed Slider after its receipt is dismissed", async () => {
    function Settings() {
      const [change, setChange] = useState<AgentChangeReceipt | null>({ ...receipt, targets: ["volume"] });
      return (
        <AgentChange change={change} onDismiss={() => setChange(null)}>
          <Switch label="Suggestions" defaultChecked />
          <AgentChangeTarget name="volume" before={20} after={80}>
            {(value) => <Slider label="Volume" value={value} onValueChange={() => {}} />}
          </AgentChangeTarget>
        </AgentChange>
      );
    }

    await render(<Settings />);
    await act(() => observers[0]!.reveal());
    const control = page.getByRole("slider", { name: "Volume" });
    await expect.element(control).toHaveAttribute("aria-valuenow", "80");
    await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
    await expect.element(control).toHaveFocus();
  });

  it("does not move focus from elsewhere when Dismiss is invoked programmatically", async () => {
    function Settings() {
      const [change, setChange] = useState<AgentChangeReceipt | null>(receipt);
      return <Pane change={change} onDismiss={() => setChange(null)} />;
    }

    const view = await render(<Settings />);
    const elsewhere = document.createElement("button");
    elsewhere.type = "button";
    document.body.append(elsewhere);
    hosts.push(elsewhere);
    elsewhere.focus();
    await act(() => view.host.querySelector<HTMLButtonElement>('[data-ouro-part="dismiss"]')!.click());
    expect(document.activeElement).toBe(elsewhere);
  });

  it("uses the ordinary focus handoff when the changed setting is hidden", async () => {
    function Settings() {
      const [change, setChange] = useState<AgentChangeReceipt | null>(receipt);
      return (
        <AgentChange change={change} onDismiss={() => setChange(null)}>
          <Switch label="Suggestions" defaultChecked />
          <div style={{ display: "none" }}>
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={() => {}} />}
            </AgentChangeTarget>
          </div>
        </AgentChange>
      );
    }

    await render(<Settings />);
    await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
    await expect.element(page.getByRole("switch", { name: "Suggestions" })).toHaveFocus();
  });

  it("does not hand focus to a visible setting hidden from assistive technology", async () => {
    function Settings() {
      const [change, setChange] = useState<AgentChangeReceipt | null>(receipt);
      return (
        <AgentChange change={change} onDismiss={() => setChange(null)}>
          <Switch label="Suggestions" defaultChecked />
          <div aria-hidden="true">
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={() => {}} />}
            </AgentChangeTarget>
          </div>
        </AgentChange>
      );
    }

    await render(<Settings />);
    await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
    await expect.element(page.getByRole("switch", { name: "Suggestions" })).toHaveFocus();
  });

  it.each(["in progress", "completed"] as const)(
    "hands focus to the latest changed setting when its replay is %s",
    async (stage) => {
      function Settings() {
        const [change, setChange] = useState<AgentChangeReceipt | null>({ ...receipt, targets: ["agent-chat", "alerts"] });
        return (
          <AgentChange change={change} onDismiss={() => setChange(null)} showingLabel="Showing settings">
            <Switch label="Suggestions" defaultChecked />
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={() => {}} />}
            </AgentChangeTarget>
            <AgentChangeTarget name="alerts" before={false} after={true}>
              {(value) => <Switch label="Task alerts" checked={value} onCheckedChange={() => {}} />}
            </AgentChangeTarget>
          </AgentChange>
        );
      }

      const view = await render(<Settings />);
      await act(() => observers[0]!.reveal());
      await expect.element(page.getByRole("switch", { name: "Agent chat" })).toBeChecked();
      await expect.poll(() => observers[1]?.observations).toBe(1);
      if (stage === "completed") {
        await act(() => observers[1]!.reveal());
        await expect.poll(() => view.host.textContent).toContain(receipt.summary);
      }
      await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
      await expect.element(page.getByRole("switch", { name: "Task alerts" })).toHaveFocus();
    },
  );

  it("uses the ordinary focus handoff when a receipt has no matching setting", async () => {
    function Settings() {
      const [change, setChange] = useState<AgentChangeReceipt | null>(receipt);
      return <AgentChange change={change} onDismiss={() => setChange(null)}><Switch label="Suggestions" /></AgentChange>;
    }

    await render(<Settings />);
    await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
    await expect.element(page.getByRole("switch", { name: "Suggestions" })).toHaveFocus();
  });

  it("does not hand focus to a setting from a replaced receipt", async () => {
    function Settings() {
      const [change, setChange] = useState<AgentChangeReceipt | null>(receipt);
      return (
        <>
          <button onClick={() => setChange({ id: "replacement", summary: "Changed another setting", by: "Your agent", targets: ["missing"] })}>Replace change</button>
          <AgentChange change={change} onDismiss={() => setChange(null)}>
            <Switch label="Suggestions" defaultChecked />
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={() => {}} />}
            </AgentChangeTarget>
          </AgentChange>
        </>
      );
    }

    const view = await render(<Settings />);
    await act(() => observers[0]!.reveal());
    await expect.element(page.getByRole("switch", { name: "Agent chat" })).toBeChecked();
    await userEvent.click(page.getByRole("button", { name: "Replace change" }));
    await expect.poll(() => view.host.textContent).toContain("Changed another setting");
    await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
    await expect.element(page.getByRole("switch", { name: "Suggestions" })).toHaveFocus();
  });

  it("hands focus to the changed setting of a replacement receipt", async () => {
    function Settings() {
      const [change, setChange] = useState<AgentChangeReceipt | null>(receipt);
      return (
        <>
          <button onClick={() => setChange({ id: "replacement", summary: "Changed task alerts", by: "Your agent", targets: ["alerts"] })}>Replace change</button>
          <AgentChange change={change} onDismiss={() => setChange(null)}>
            <Switch label="Suggestions" defaultChecked />
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={() => {}} />}
            </AgentChangeTarget>
            <AgentChangeTarget name="alerts" before={false} after={true}>
              {(value) => <Switch label="Task alerts" checked={value} onCheckedChange={() => {}} />}
            </AgentChangeTarget>
          </AgentChange>
        </>
      );
    }

    const view = await render(<Settings />);
    await userEvent.click(page.getByRole("button", { name: "Replace change" }));
    await expect.poll(() => view.host.textContent).toContain("Changed task alerts");
    await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
    await expect.element(page.getByRole("switch", { name: "Task alerts" })).toHaveFocus();
  });

  it("does not steal focus that the app moves when it dismisses the receipt", async () => {
    function Settings() {
      const [change, setChange] = useState<AgentChangeReceipt | null>(receipt);
      const next = useRef<HTMLButtonElement>(null);
      return (
        <>
          <button ref={next}>Next action</button>
          <AgentChange change={change} onDismiss={() => {
            setChange(null);
            queueMicrotask(() => next.current?.focus());
          }}>
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={() => {}} />}
            </AgentChangeTarget>
          </AgentChange>
        </>
      );
    }

    await render(<Settings />);
    await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
    await expect.element(page.getByRole("button", { name: "Next action" })).toHaveFocus();
  });

  it("does not scroll the pane when focus moves to a partly visible changed setting", async () => {
    let scrollAtDismiss = -1;
    function Settings() {
      const [change, setChange] = useState<AgentChangeReceipt | null>(receipt);
      const scroller = useRef<HTMLDivElement>(null);
      const setting = useRef<HTMLButtonElement>(null);
      return (
        <AgentChange change={change} onDismiss={() => {
          const pane = scroller.current!;
          const control = setting.current!;
          pane.scrollTop += control.getBoundingClientRect().bottom - pane.getBoundingClientRect().bottom - 8;
          scrollAtDismiss = pane.scrollTop;
          setChange(null);
        }}>
          <div ref={scroller} data-testid="focus-scroll" style={{ height: 80, width: 240, overflow: "auto" }}>
            <div style={{ height: 160 }} />
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => <button ref={setting} type="button" style={{ height: 40 }}>Agent chat {String(value)}</button>}
            </AgentChangeTarget>
            <div style={{ height: 160 }} />
          </div>
        </AgentChange>
      );
    }

    const view = await render(<Settings />);
    await act(() => observers[0]!.reveal());
    await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
    const control = page.getByRole("button", { name: "Agent chat true" });
    await expect.element(control).toHaveFocus();
    const pane = view.host.querySelector<HTMLDivElement>('[data-testid="focus-scroll"]')!;
    const bounds = pane.getBoundingClientRect();
    const controlBounds = view.host.querySelector<HTMLButtonElement>('[data-testid="focus-scroll"] button')!.getBoundingClientRect();
    expect(controlBounds.bottom).toBeGreaterThan(bounds.bottom);
    expect((controlBounds.top + controlBounds.bottom) / 2).toBeLessThan(bounds.bottom);
    expect(pane.scrollTop).toBe(scrollAtDismiss);
  });

  it("hands focus elsewhere when a changed setting becomes covered during dismissal", async () => {
    function Settings() {
      const [change, setChange] = useState<AgentChangeReceipt | null>(receipt);
      const cover = useRef<HTMLDivElement>(null);
      return (
        <AgentChange change={change} onDismiss={() => {
          setChange(null);
          queueMicrotask(() => { cover.current!.style.display = "block"; });
        }}>
          <Switch label="Suggestions" defaultChecked />
          <div style={{ position: "relative" }}>
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={() => {}} />}
            </AgentChangeTarget>
            <div ref={cover} style={{ position: "absolute", inset: 0, display: "none" }} />
          </div>
        </AgentChange>
      );
    }

    await render(<Settings />);
    await act(() => observers[0]!.reveal());
    await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
    await expect.element(page.getByRole("switch", { name: "Suggestions" })).toHaveFocus();
  });

  it("does not hand focus to an obscured visible input inside a larger setting", async () => {
    function Settings() {
      const [change, setChange] = useState<AgentChangeReceipt | null>(receipt);
      return (
        <AgentChange change={change} onDismiss={() => setChange(null)}>
          <button>Other setting</button>
          <AgentChangeTarget name="agent-chat" before="off" after="on">
            {(value) => (
              <div style={{ position: "relative", width: 240, height: 48 }}>
                <input aria-label="Agent chat" value={value} readOnly style={{ width: 80, height: 48 }} />
                <div aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, width: 80, height: 48 }} />
              </div>
            )}
          </AgentChangeTarget>
        </AgentChange>
      );
    }

    await render(<Settings />);
    await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
    await expect.element(page.getByRole("button", { name: "Other setting" })).toHaveFocus();
  });

  it("does no layout reads or observation while change is null, and renders the current value", async () => {
    Reflect.deleteProperty(window, Symbol.for("ouro-ui.theme-checked"));
    const reads = watchLayoutReads();
    const resize = vi.spyOn(window, "ResizeObserver");
    const mutation = vi.spyOn(window, "MutationObserver");
    const frame = vi.spyOn(window, "requestAnimationFrame");
    const contains = vi.spyOn(Element.prototype, "contains");
    const renderSetting = vi.fn((value: boolean) => <span data-testid="setting">{String(value)}</span>);
    const dismiss = vi.fn();
    const view = await render(
      <AgentChange change={null} onDismiss={dismiss}>
        <AgentChangeTarget name="agent-chat" before={false} after={true}>
          {renderSetting}
        </AgentChangeTarget>
      </AgentChange>,
    );
    reads.stop();
    expect(reads.names()).toEqual([]);
    expect(observers).toHaveLength(0);
    expect(resize).not.toHaveBeenCalled();
    expect(mutation).not.toHaveBeenCalled();
    expect(frame).not.toHaveBeenCalled();
    expect(dismiss).not.toHaveBeenCalled();
    expect(renderSetting).toHaveBeenCalledTimes(1);
    expect(view.host.textContent).toBe("true");
    const target = view.host.querySelector('[data-testid="setting"]')!.parentElement!.parentElement!;
    expect(contains.mock.contexts).not.toContain(target);
    expect(view.host.querySelector('[data-ouro-part="highlight"]')).toBeNull();
    expect(view.host.querySelector('[aria-hidden="true"]')).toBeNull();
  });

  it("schedules no receipt cleanup when an unchanged pane is removed", async () => {
    const view = await render(<Pane change={null} />);
    const nativeQueueMicrotask = window.queueMicrotask.bind(window);
    const componentTasks: string[] = [];
    vi.spyOn(window, "queueMicrotask").mockImplementation((callback) => {
      const stack = new Error().stack ?? "";
      if (stack.includes("/agent-change.tsx:")) componentTasks.push(stack);
      nativeQueueMicrotask(callback);
    });
    await view.rerender(null);
    expect(componentTasks).toEqual([]);
  });

  it("does not replay or rerender a named target omitted from the receipt", async () => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);
    const renderSetting = vi.fn((value: boolean) => <span>{String(value)}</span>);
    await render(
      <AgentChange change={{ ...receipt, targets: ["another"] }} onDismiss={() => {}}>
        <AgentChangeTarget name="agent-chat" before={false} after={true}>{renderSetting}</AgentChangeTarget>
      </AgentChange>,
    );
    expect(renderSetting).toHaveBeenCalledOnce();
    expect(renderSetting).toHaveBeenCalledWith(true);
    expect(observers).toHaveLength(0);
  });

  it("scrolls to the changed setting, shows before until visible, and announces once without moving focus", async () => {
    const view = await render(<Pane change={null} after={false} />);
    const elsewhere = document.createElement("button");
    elsewhere.type = "button";
    elsewhere.textContent = "Elsewhere";
    document.body.append(elsewhere);
    hosts.push(elsewhere);
    elsewhere.focus();
    const heard = watchAnnouncements();
    try {
      await view.rerender(<Pane change={receipt} />);
      const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
      expect(view.host.textContent!.replaceAll("\u00a0", " ")).toContain("Showing: Turned on agent chat · Your agent");
      expect(control.getAttribute("aria-checked")).toBe("false");
      expect(document.activeElement).toBe(elsewhere);
      await expect.poll(() => heard.count("Turned on agent chat")).toBe(1);
      expect(heard.count("Showing:")).toBe(0);
      await expect.poll(() => vi.mocked(Element.prototype.scrollIntoView).mock.calls.length).toBe(1);
      expect(observers).toHaveLength(1);
      await act(() => observers[0]!.reveal());
      await expect.poll(() => control.getAttribute("aria-checked")).toBe("true");
      await expect.poll(() => view.host.textContent!.replaceAll("\u00a0", " ")).toContain("Turned on agent chat · Your agent");
      await expect.poll(() => heard.count("Turned on agent chat")).toBe(1);
      expect(heard.matching("Turned on agent chat")[0]!.region.getAttribute("aria-live")).toBe("polite");
      expect(heard.matching("Turned on agent chat")[0]!.text).toBe("Turned on agent chat · Your agent");
      expect(document.activeElement).toBe(elsewhere);
      await view.rerender(<Pane change={{ ...receipt }} />);
      await act(() => {});
      expect(heard.count("Turned on agent chat")).toBe(1);
      expect(vi.mocked(Element.prototype.scrollIntoView)).toHaveBeenCalledTimes(1);
    } finally {
      heard.stop();
    }
  });

  it("announces the receipt even when another component announces at the same time", async () => {
    const heard = watchAnnouncements();
    try {
      await render(<Pane change={receipt} />);
      announce("Loading another setting");
      await expect.poll(() => heard.count(receipt.summary)).toBe(1);
      await expect.poll(() => heard.count("Loading another setting")).toBe(1);
      expect(heard.matching(receipt.summary)[0]!.region.getAttribute("aria-live")).toBe("polite");
    } finally {
      heard.stop();
    }
  });

  it("waits until after the action to announce the receipt", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const view = await render(<Pane change={null} />);
      await view.rerender(<Pane change={receipt} />);
      const message = () => [...document.querySelectorAll("[data-ouro-announcer]")].find((region) =>
        region.textContent?.includes(receipt.summary),
      );
      vi.advanceTimersByTime(AFTER_ACTION_MS - 1);
      expect(message()).toBeUndefined();
      vi.advanceTimersByTime(1);
      expect(message()?.textContent).toBe("Turned on agent chat · Your agent");
    } finally {
      vi.useRealTimers();
    }
  });

  it("plays the switch's own transition after the setting becomes visible", async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    const view = await render(<Pane change={receipt} />);
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    const thumb = control.querySelector<HTMLElement>("[data-ouro-switch-thumb]")!;
    let transition: Animation | undefined;
    const watch = new MutationObserver(() => {
      if (control.getAttribute("aria-checked") !== "true") return;
      void getComputedStyle(thumb).translate;
      transition = thumb.getAnimations().find((animation) => animation instanceof CSSTransition && animation.transitionProperty === "translate");
      transition?.pause();
    });
    watch.observe(control, { attributes: true, attributeFilter: ["aria-checked"] });
    try {
      expect(control.getAttribute("aria-checked")).toBe("false");
      await act(() => observers[0]!.reveal());
      await expect.poll(() => transition).toBeDefined();
      const duration = parseDuration(getComputedStyle(document.documentElement).getPropertyValue("--ouro-duration-press"));
      transition!.currentTime = duration / 2;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const offset = parseFloat(getComputedStyle(thumb).translate);
      expect(offset).toBeGreaterThan(0);
      expect(offset).toBeLessThan(16);
    } finally {
      watch.disconnect();
      transition?.finish();
    }
  });

  it("holds the old setting while its visible row highlight arrives", async () => {
    const view = await render(<Pane change={receipt} />);
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    let arrival: Animation | undefined;
    const pauseArrival = (event: TransitionEvent) => {
      if (event.propertyName !== "background-color") return;
      arrival = highlight.getAnimations().find((animation) =>
        animation instanceof CSSTransition && animation.transitionProperty === "background-color",
      );
      arrival?.pause();
    };
    highlight.addEventListener("transitionrun", pauseArrival);
    try {
      await act(() => observers[0]!.reveal());
      await expect.poll(() => arrival).toBeDefined();
      expect(control.getAttribute("aria-checked")).toBe("false");
      const fast = parseDuration(getComputedStyle(document.documentElement).getPropertyValue("--ouro-duration-fast"));
      expect(arrival!.effect!.getComputedTiming().endTime).toBeLessThanOrEqual(fast * 2);
      arrival!.finish();
      await expect.poll(() => control.getAttribute("aria-checked")).toBe("true");
    } finally {
      highlight.removeEventListener("transitionrun", pauseArrival);
      arrival?.finish();
    }
  });

  it("does not hold the old setting for an unrelated highlight transition", async () => {
    const view = await render(<Pane change={receipt} />);
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    highlight.style.transition = "opacity 10s linear, background-color 200ms linear";
    void getComputedStyle(highlight).opacity;
    highlight.style.opacity = "0.5";
    let unrelated: CSSTransition | undefined;
    try {
      await expect.poll(() => {
        unrelated = highlight.getAnimations().find((animation): animation is CSSTransition =>
          animation instanceof CSSTransition && animation.transitionProperty === "opacity",
        );
        return unrelated;
      }).toBeDefined();
      unrelated!.pause();
      await act(() => observers[0]!.reveal());
      await expect.poll(() => control.getAttribute("aria-checked")).toBe("true");
      expect(unrelated!.playState).toBe("paused");
    } finally {
      unrelated?.cancel();
    }
  });

  it("washes the whole row through the control's motion, then fades on its own", async () => {
    const view = await render(<Pane change={receipt} />);
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    const row = highlight.parentElement!;
    const rowBox = row.getBoundingClientRect();
    const washBox = highlight.getBoundingClientRect();
    expect(washBox.width).toBeCloseTo(rowBox.width);
    expect(washBox.height).toBeCloseTo(rowBox.height);
    expect(Number.parseFloat(getComputedStyle(highlight).outlineWidth)).toBeGreaterThan(0);
    let fade: Animation | undefined;
    const watch = new MutationObserver(() => {
      if (control.getAttribute("aria-checked") !== "true") return;
      void getComputedStyle(highlight).opacity;
      fade = highlight.getAnimations().find((animation) =>
        animation instanceof CSSTransition && animation.transitionProperty === "opacity",
      );
      fade?.pause();
    });
    watch.observe(control, { attributes: true, attributeFilter: ["aria-checked"] });
    try {
      await act(() => observers[0]!.reveal());
      await expect.poll(() => fade).toBeDefined();
      expect(getComputedStyle(highlight).outlineColor).toBe("rgba(0, 0, 0, 0)");
      const duration = parseDuration(getComputedStyle(document.documentElement).getPropertyValue("--ouro-duration-press"));
      fade!.currentTime = duration / 2;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      expect(Number.parseFloat(getComputedStyle(highlight).opacity)).toBeCloseTo(1, 2);
      fade!.finish();
      await expect.poll(() => getComputedStyle(highlight).opacity).toBe("0");
    } finally {
      watch.disconnect();
      fade?.finish();
    }
  });

  it("keeps the default receipt and Dismiss in place while the setting changes", async () => {
    const view = await render(
      <AgentChange change={receipt} onDismiss={() => {}}>
        <AgentChangeTarget name="agent-chat" before={false} after={true}>
          {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={() => {}} />}
        </AgentChangeTarget>
      </AgentChange>,
    );
    const dismiss = view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!;
    const place = () => {
      const { x, y } = dismiss.getBoundingClientRect();
      return { x, y };
    };
    const initial = place();
    expect(view.host.textContent).toContain(receipt.summary);
    expect(view.host.textContent).not.toContain("Showing:");
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.querySelector('[role="switch"]')!.getAttribute("aria-checked")).toBe("true");
    expect(view.host.textContent).toContain(receipt.summary);
    expect(place()).toEqual(initial);
  });

  it("shows a replay line until the setting has changed and its highlight has finished", async () => {
    const view = await render(<Pane change={receipt} />);
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    const animation = highlight.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 10_000 });
    animation.pause();
    try {
      expect(view.host.textContent!.replaceAll("\u00a0", " ")).toContain(`Showing: ${receipt.summary} · Your agent`);
      expect(control.getAttribute("aria-checked")).toBe("false");
      await act(() => observers[0]!.reveal());
      await expect.poll(() => control.getAttribute("aria-checked")).toBe("true");
      expect(view.host.textContent).toContain(`Showing: ${receipt.summary}`);
      animation.finish();
      await expect.poll(() => view.host.textContent).not.toContain("Showing:");
      expect(view.host.textContent).toContain(receipt.summary);
    } finally {
      animation.cancel();
    }
  });

  it("uses the supplied replay label while a target is pending", async () => {
    const view = await render(
      <AgentChange change={receipt} onDismiss={() => {}} showingLabel="Showing the update">
        <AgentChangeTarget name="agent-chat" before={false} after={true}>{(value) => <span>{String(value)}</span>}</AgentChangeTarget>
      </AgentChange>,
    );
    expect(view.host.textContent).toContain("Showing the update");
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.textContent).toContain(receipt.summary);
  });

  it("shows the summary when no matching target is present", async () => {
    const view = await render(<AgentChange change={receipt} onDismiss={() => {}}><span>Settings</span></AgentChange>);
    await expect.poll(() => view.host.textContent).not.toContain("Showing:");
    expect(view.host.textContent).toContain(receipt.summary);
    expect(vi.mocked(Element.prototype.scrollIntoView)).not.toHaveBeenCalled();
  });

  it("shows each replacement summary when no targets are present", async () => {
    const pane = (change: AgentChangeReceipt) => <AgentChange change={change} onDismiss={() => {}}>Settings</AgentChange>;
    const view = await render(pane(receipt));
    await expect.poll(() => view.host.textContent).not.toContain("Showing:");
    expect(view.host.textContent).toContain(receipt.summary);
    const replacement = { ...receipt, id: "another", summary: "Changed another setting" };
    await view.rerender(pane(replacement));
    await expect.poll(() => view.host.textContent).not.toContain("Showing:");
    expect(view.host.textContent).toContain(replacement.summary);
  });

  it("cancels the empty replay's frame when its receipt is dismissed", async () => {
    const frame = vi.spyOn(window, "requestAnimationFrame");
    const cancel = vi.spyOn(window, "cancelAnimationFrame");
    const view = await render(<AgentChange change={receipt} onDismiss={() => {}}>Settings</AgentChange>);
    const scheduled = frame.mock.results.at(-1)?.value;
    expect(scheduled).toBeTypeOf("number");
    await view.rerender(<AgentChange change={null} onDismiss={() => {}}>Settings</AgentChange>);
    expect(cancel).toHaveBeenCalledWith(scheduled);
  });

  it("shows the replay line again when a target arrives after the receipt", async () => {
    const pane = (showTarget: boolean) => (
      <AgentChange change={receipt} onDismiss={() => {}} showingLabel={`Showing: ${receipt.summary}`}>
        {showTarget && (
          <AgentChangeTarget name="agent-chat" before={false} after={true}>
            {(value) => <span>{String(value)}</span>}
          </AgentChangeTarget>
        )}
      </AgentChange>
    );
    const view = await render(pane(false));
    await expect.poll(() => view.host.textContent).not.toContain("Showing:");
    expect(view.host.textContent).toContain(receipt.summary);
    await view.rerender(pane(true));
    expect(view.host.textContent).toContain(`Showing: ${receipt.summary}`);
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.textContent).not.toContain("Showing:");
  });

  it("finishes the replay line if its last pending target is removed", async () => {
    const pane = (showTarget: boolean) => (
      <AgentChange change={receipt} onDismiss={() => {}} showingLabel={`Showing: ${receipt.summary}`}>
        {showTarget && <AgentChangeTarget name="agent-chat" before={false} after={true}>{(value) => <span>{String(value)}</span>}</AgentChangeTarget>}
      </AgentChange>
    );
    const view = await render(pane(true));
    expect(view.host.textContent).toContain(`Showing: ${receipt.summary}`);
    await view.rerender(pane(false));
    await expect.poll(() => view.host.textContent).not.toContain("Showing:");
  });

  it("does not finish a replacement receipt when the previous highlight ends", async () => {
    const view = await render(<Pane change={receipt} />);
    const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    const animations = vi.spyOn(highlight, "getAnimations");
    const animation = highlight.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 10_000 });
    animation.pause();
    try {
      await act(() => observers[0]!.reveal());
      await expect.poll(() => view.host.querySelector('[role="switch"]')!.getAttribute("aria-checked")).toBe("true");
      await expect.poll(() => animations).toHaveBeenCalled();
      const replacement = { ...receipt, id: "change-2", summary: "Changed the setting again" };
      await view.rerender(<Pane change={replacement} />);
      animation.finish();
      await act(async () => { await Promise.resolve(); });
      expect(view.host.textContent).toContain(`Showing: ${replacement.summary}`);
      await act(() => observers[1]!.reveal());
      await expect.poll(() => view.host.textContent).not.toContain("Showing:");
    } finally {
      animation.cancel();
    }
  });

  it("does not let a removed target finish a replacement receipt later", async () => {
    const view = await render(<Pane change={receipt} />);
    const deferred: VoidFunction[] = [];
    vi.spyOn(window, "queueMicrotask").mockImplementation((callback) => { deferred.push(callback); });
    const replacement = { ...receipt, id: "change-2", summary: "Changed the setting again" };
    await view.rerender(<Pane change={replacement} />);
    expect(deferred.length).toBeGreaterThan(0);
    await act(() => observers[1]!.reveal());
    await expect.poll(() => view.host.textContent).not.toContain("Showing:");
    await act(() => deferred.splice(0).forEach((callback) => callback()));
    expect(view.host.textContent).toContain(replacement.summary);
    expect(view.host.textContent).not.toContain("Showing:");
  });

  it("keeps the attribution separator with its first word while long names can wrap", async () => {
    const view = await render(<Pane change={{ ...receipt, by: "Your agent with a long name" }} />);
    const detail = view.host.querySelector<HTMLElement>(".text-muted-foreground")!;
    const text = detail.parentElement!;
    text.style.flex = "none";
    const summary = text.firstChild!;
    const lastSummary = document.createRange();
    const lastSummaryIndex = summary.textContent!.trimEnd().length - 1;
    lastSummary.setStart(summary, lastSummaryIndex);
    lastSummary.setEnd(summary, lastSummaryIndex + 1);
    const dot = document.createRange();
    dot.setStart(detail.firstChild!, 0);
    dot.setEnd(detail.firstChild!, 1);
    const by = detail.lastChild!;
    const firstLetter = by.textContent!.startsWith("·") ? 2 : 0;
    const first = document.createRange();
    first.setStart(by, firstLetter);
    first.setEnd(by, firstLetter + 1);
    const last = document.createRange();
    last.setStart(by, by.textContent!.length - 1);
    last.setEnd(by, by.textContent!.length);
    const dangling: number[] = [];
    const leading: number[] = [];
    let wraps = false;
    for (let width = 120; width <= 380; width += 2) {
      text.style.width = `${width}px`;
      if (Math.abs(dot.getBoundingClientRect().top - first.getBoundingClientRect().top) > 1) dangling.push(width);
      if (Math.abs(dot.getBoundingClientRect().top - lastSummary.getBoundingClientRect().top) > 1) leading.push(width);
      if (last.getBoundingClientRect().top - first.getBoundingClientRect().top > 1) wraps = true;
    }
    expect(dangling).toEqual([]);
    expect(leading).toEqual([]);
    expect(wraps).toBe(true);
  });

  it("paints the receipt on the surface its surrounding scroller declares", async () => {
    const view = await render(<Pane change={receipt} />);
    view.host.style.setProperty("--ouro-scroller-surface", "rgb(16, 23, 31)");
    expect(getComputedStyle(view.host.querySelector<HTMLElement>(".sticky")!).backgroundColor).toBe("rgb(16, 23, 31)");
  });

  it("changes only the named targets, and keeps each before value until that target is visible", async () => {
    const view = await render(
      <AgentChange change={{ ...receipt, targets: ["one", "two"] }} onDismiss={() => {}}>
        <AgentChangeTarget name="one" before={1} after={2}>{(value) => <span data-testid="one">{value}</span>}</AgentChangeTarget>
        <AgentChangeTarget name="two" before="quiet" after="loud">{(value) => <span data-testid="two">{value}</span>}</AgentChangeTarget>
        <AgentChangeTarget name="other" before={false} after={true}>{(value) => <span data-testid="other">{String(value)}</span>}</AgentChangeTarget>
      </AgentChange>,
    );
    expect(view.host.querySelector('[data-testid="one"]')!.textContent).toBe("1");
    expect(view.host.querySelector('[data-testid="two"]')!.textContent).toBe("quiet");
    expect(view.host.querySelector('[data-testid="other"]')!.textContent).toBe("true");
    expect(observers).toHaveLength(2);
    expect(observers[0]!.observations).toBe(1);
    expect(observers[1]!.observations).toBe(0);
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.querySelector('[data-testid="one"]')!.textContent).toBe("2");
    expect(view.host.querySelector('[data-testid="two"]')!.textContent).toBe("quiet");
    await expect.poll(() => vi.mocked(Element.prototype.scrollIntoView).mock.calls.length).toBe(2);
    const secondScroll = vi.mocked(Element.prototype.scrollIntoView).mock.contexts[1];
    if (!(secondScroll instanceof Element)) throw new Error("the second scroll has no target element");
    expect(secondScroll.contains(view.host.querySelector('[data-testid="two"]'))).toBe(true);
    await act(() => observers[1]!.reveal());
    await expect.poll(() => view.host.querySelector('[data-testid="two"]')!.textContent).toBe("loud");
    expect(vi.mocked(Element.prototype.scrollIntoView)).toHaveBeenCalledTimes(2);
  });

  it("compares whole arrays without equating them to other values", () => {
    expect(sameSettingValue(["one", "two"], ["one", "two"])).toBe(true);
    expect(sameSettingValue(["one", "two"], ["one", "three"])).toBe(false);
    expect(sameSettingValue(["one"], ["one", "two"])).toBe(false);
    expect(sameSettingValue(["a"], "a")).toBe(false);
    expect(sameSettingValue("a", ["a"])).toBe(false);
  });

  it("stops at the document when the receipt is detached", () => {
    const target = document.createElement("div");
    const contains = vi.spyOn(document.documentElement, "contains").mockImplementation(() => {
      if (contains.mock.calls.length > 2) throw new Error("The document was searched repeatedly");
      return false;
    });
    const queue: ScrollQueue = {
      token: Symbol("receipt"),
      receipt: document.createElement("div"),
      pending: new Map(),
      completed: new Set(),
      padding: new Map(),
      current: target,
      reduced: false,
      finish: vi.fn(),
    };
    expect(() => scrollTarget(queue, target)).not.toThrow();
    expect(contains).toHaveBeenCalledTimes(2);
  });

  it("explains a missing snap highlight and restores the setting's margins", () => {
    const host = document.createElement("div");
    const receiptLine = document.createElement("div");
    const scroller = document.createElement("div");
    const spacer = document.createElement("div");
    const target = document.createElement("div");
    scroller.style.cssText = "height: 100px; overflow-y: auto; scroll-snap-type: y mandatory";
    spacer.style.height = "400px";
    target.style.cssText = "height: 40px; scroll-margin-block-start: 12px; scroll-margin-block-end: 20px";
    scroller.append(spacer, target);
    host.append(receiptLine, scroller);
    document.body.append(host);
    hosts.push(host);
    const queue: ScrollQueue = {
      token: Symbol("receipt"),
      receipt: receiptLine,
      pending: new Map(),
      completed: new Set(),
      padding: new Map(),
      current: target,
      reduced: false,
      finish: vi.fn(),
    };
    expect(() => scrollTarget(queue, target)).toThrow("[ouro-ui] AgentChange: the changed setting has no highlight. Fix: do not remove AgentChange's highlight from the DOM.");
    target.append(document.createElement("div"));
    expect(() => scrollTarget(queue, target)).toThrow("[ouro-ui] AgentChange: the changed setting has no highlight. Fix: do not remove AgentChange's highlight from the DOM.");
    expect(target.style.scrollMarginBlockStart).toBe("12px");
    expect(target.style.scrollMarginBlockEnd).toBe("20px");
  });

  it("preserves important inline scroll margins after scrolling a setting", () => {
    const line = document.createElement("div");
    const target = document.createElement("div");
    target.style.setProperty("scroll-margin-block-start", "12px", "important");
    target.style.setProperty("scroll-margin-block-end", "20px", "important");
    document.body.append(line, target);
    hosts.push(line, target);
    const queue: ScrollQueue = {
      token: Symbol("receipt"),
      receipt: line,
      pending: new Map(),
      completed: new Set(),
      padding: new Map(),
      current: target,
      reduced: false,
      finish: vi.fn(),
    };
    scrollTarget(queue, target);
    expect(target.style.getPropertyValue("scroll-margin-block-start")).toBe("12px");
    expect(target.style.getPropertyPriority("scroll-margin-block-start")).toBe("important");
    expect(target.style.getPropertyValue("scroll-margin-block-end")).toBe("20px");
    expect(target.style.getPropertyPriority("scroll-margin-block-end")).toBe("important");
  });

  it.each([
    { axis: "y", top: 90, height: 40, block: "center" },
    { axis: "block", top: 90, height: 40, block: "center" },
    { axis: "both", top: 90, height: 40, block: "center" },
    { axis: "x", top: 90, height: 40, block: "nearest" },
    { axis: "none", top: 90, height: 40, block: "nearest" },
    { axis: "y", top: 120, height: 40, block: "center" },
    { axis: "y", top: 140, height: 40, block: "nearest" },
    { axis: "y", top: 270, height: 40, block: "nearest" },
    { axis: "y", top: 271, height: 40, block: "center" },
    { axis: "y", top: 90, height: 160, block: "center" },
    { axis: "y", top: 90, height: 200, block: "center" },
    { axis: "y", top: 90, height: 201, block: "nearest" },
    { axis: "y", top: 120, height: 170, block: "nearest" },
  ] as const)("scrolls a $axis snapping row at $top with height $height using $block", ({ axis, top, height, block }) => {
    const scroller = document.createElement("div");
    const line = document.createElement("div");
    const target = document.createElement("div");
    const highlight = document.createElement("div");
    const spacer = document.createElement("div");
    scroller.style.cssText = `box-sizing: content-box; height: 200px; overflow-y: auto; border-top: 10px solid; scroll-snap-type: ${axis === "none" ? axis : `${axis} mandatory`}`;
    line.style.height = "40px";
    target.style.height = `${height}px`;
    highlight.dataset.ouroPart = "highlight";
    spacer.style.height = "500px";
    target.append(highlight);
    scroller.append(line, spacer, target);
    document.body.append(scroller);
    hosts.push(scroller);
    expect(scroller.clientTop).toBe(10);
    expect(scroller.clientHeight).toBe(200);
    vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 200, 210));
    vi.spyOn(line, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 200, 40));
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue(new DOMRect(0, top, 200, height));
    let marginEnd = 0;
    vi.mocked(Element.prototype.scrollIntoView).mockImplementation(() => {
      marginEnd = parseFloat(getComputedStyle(target).scrollMarginBlockEnd);
    });
    const state: ScrollQueue = {
      token: Symbol("receipt"),
      receipt: line,
      pending: new Map(),
      completed: new Set(),
      padding: new Map(),
      current: target,
      reduced: false,
      finish: vi.fn(),
    };
    scrollTarget(state, target);
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.lastCall?.[0]).toMatchObject({ block });
    expect(marginEnd).toBeGreaterThanOrEqual(8);
  });

  it.each([
    { top: 105, height: 40, block: "center" },
    { top: 110, height: 40, block: "nearest" },
    { top: 150, height: 40, block: "nearest" },
    { top: 90, height: 180, block: "center" },
  ] as const)("uses the inner scrollport's bounds for a nested row at $top with height $height", ({ top, height, block }) => {
    const outer = document.createElement("div");
    const line = document.createElement("div");
    const inner = document.createElement("div");
    const target = document.createElement("div");
    const highlight = document.createElement("div");
    const spacer = document.createElement("div");
    outer.style.cssText = "height: 400px; overflow-y: auto";
    line.style.height = "40px";
    inner.style.cssText = "height: 200px; overflow-y: auto; border-top: 10px solid; scroll-snap-type: y mandatory";
    target.style.height = `${height}px`;
    highlight.dataset.ouroPart = "highlight";
    spacer.style.height = "500px";
    target.append(highlight);
    inner.append(spacer, target);
    outer.append(line, inner, spacer.cloneNode());
    document.body.append(outer);
    hosts.push(outer);
    vi.spyOn(inner, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 200, 210));
    vi.spyOn(line, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 160, 200, 40));
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue(new DOMRect(0, top, 200, height));
    const state: ScrollQueue = {
      token: Symbol("receipt"),
      receipt: line,
      pending: new Map(),
      completed: new Set(),
      padding: new Map(),
      current: target,
      reduced: false,
      finish: vi.fn(),
    };
    scrollTarget(state, target);
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.lastCall?.[0]).toMatchObject({ block });
  });

  it("uses the viewport edge when the document itself is the snapping scrollport", () => {
    const root = document.documentElement;
    const previous = root.style.scrollSnapType;
    const target = document.createElement("div");
    const highlight = document.createElement("div");
    highlight.dataset.ouroPart = "highlight";
    target.append(highlight);
    document.body.append(target);
    hosts.push(target);
    root.style.scrollSnapType = "y mandatory";
    vi.spyOn(root, "getBoundingClientRect").mockReturnValue(new DOMRect(0, -200, 390, 844));
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue(new DOMRect(0, -10, 100, 20));
    const state: ScrollQueue = {
      token: Symbol("receipt"),
      receipt: document.createElement("div"),
      pending: new Map(),
      completed: new Set(),
      padding: new Map(),
      current: target,
      reduced: false,
      finish: vi.fn(),
    };
    try {
      scrollTarget(state, target);
      expect(vi.mocked(Element.prototype.scrollIntoView).mock.lastCall?.[0]).toMatchObject({ block: "center" });
    } finally {
      root.style.scrollSnapType = previous;
    }
  });

  it("preserves app padding edits across successive and repeated receipt cleanup", () => {
    const outer = document.createElement("div");
    const line = document.createElement("div");
    const inner = document.createElement("div");
    const target = document.createElement("div");
    const spacer = document.createElement("div");
    outer.style.cssText = "height: 220px; overflow-y: auto; scroll-snap-type: y mandatory; scroll-padding-block-start: 11px";
    line.style.height = "40px";
    inner.style.cssText = "height: 100px; overflow-y: auto";
    target.style.height = "40px";
    spacer.style.height = "400px";
    inner.append(target, spacer);
    outer.append(line, inner, spacer.cloneNode());
    document.body.append(outer);
    hosts.push(outer);
    const queue = (): ScrollQueue => ({
      token: Symbol("receipt"),
      receipt: line,
      pending: new Map(),
      completed: new Set(),
      padding: new Map(),
      current: target,
      reduced: false,
      finish: vi.fn(),
    });
    const first = queue();
    scrollTarget(first, target);
    const applied = outer.style.scrollPaddingBlockStart;
    expect(applied).not.toBe("11px");
    restoreScrollPadding(first);
    expect(outer.style.scrollPaddingBlockStart).toBe("11px");
    outer.style.scrollPaddingBlockStart = applied;
    restoreScrollPadding(first);
    expect(outer.style.scrollPaddingBlockStart).toBe(applied);
    const second = queue();
    scrollTarget(second, target);
    restoreScrollPadding(second);
    expect(outer.style.scrollPaddingBlockStart).toBe(applied);
  });

  it("preserves a padding edit made between receipts sharing a snapping scrollport", () => {
    const outer = document.createElement("div");
    const line = document.createElement("div");
    const inner = document.createElement("div");
    const target = document.createElement("div");
    const spacer = document.createElement("div");
    outer.style.cssText = "height: 220px; overflow-y: auto; scroll-snap-type: y mandatory; scroll-padding-block-start: 11px";
    line.style.height = "40px";
    inner.style.cssText = "height: 100px; overflow-y: auto";
    target.style.height = "40px";
    spacer.style.height = "400px";
    inner.append(target, spacer);
    outer.append(line, inner, spacer.cloneNode());
    document.body.append(outer);
    hosts.push(outer);
    const queue = (): ScrollQueue => ({
      token: Symbol("receipt"),
      receipt: line,
      pending: new Map(),
      completed: new Set(),
      padding: new Map(),
      current: target,
      reduced: false,
      finish: vi.fn(),
    });
    const first = queue();
    const second = queue();
    scrollTarget(first, target);
    outer.style.setProperty("scroll-padding-block-start", "73px", "important");
    scrollTarget(second, target);
    restoreScrollPadding(first);
    restoreScrollPadding(second);
    expect(outer.style.scrollPaddingBlockStart).toBe("73px");
    expect(outer.style.getPropertyPriority("scroll-padding-block-start")).toBe("important");
  });

  it.each([
    { snap: "none", lineHeight: 40 },
    { snap: "y mandatory", lineHeight: 0 },
  ])("leaves a later padding edit alone with $snap snapping and a $lineHeight px receipt", ({ snap, lineHeight }) => {
    const outer = document.createElement("div");
    const line = document.createElement("div");
    const inner = document.createElement("div");
    const target = document.createElement("div");
    const spacer = document.createElement("div");
    outer.style.cssText = `height: 220px; overflow-y: auto; scroll-padding-block-start: 11px; scroll-snap-type: ${snap}`;
    line.style.height = `${lineHeight}px`;
    inner.style.cssText = "height: 100px; overflow-y: auto";
    target.style.height = "40px";
    spacer.style.height = "400px";
    inner.append(target, spacer);
    outer.append(line, inner, spacer.cloneNode());
    document.body.append(outer);
    hosts.push(outer);
    const state: ScrollQueue = {
      token: Symbol("receipt"),
      receipt: line,
      pending: new Map(),
      completed: new Set(),
      padding: new Map(),
      current: target,
      reduced: false,
      finish: vi.fn(),
    };
    let duringScroll = "";
    vi.mocked(Element.prototype.scrollIntoView).mockImplementation(() => { duringScroll = outer.style.scrollPaddingBlockStart; });
    scrollTarget(state, target);
    expect(outer.style.scrollPaddingBlockStart).toBe("11px");
    expect(duringScroll).not.toBe("11px");
    outer.style.scrollPaddingBlockStart = duringScroll;
    restoreScrollPadding(state);
    expect(outer.style.scrollPaddingBlockStart).toBe(duringScroll);
  });

  it.each(["strict setup", "replacement without targets"] as const)("keeps scroll padding owned through %s", async (scenario) => {
    const pane = (change: AgentChangeReceipt | null) => {
      const content = (
        <div data-testid="outer" style={{ height: 220, overflowY: "auto", scrollSnapType: "y mandatory", scrollPaddingBlockStart: "11px" }}>
          <AgentChange change={change} onDismiss={() => {}}>
            <div style={{ height: 100, overflowY: "auto" }}>
              <AgentChangeTarget name="agent-chat" before={false} after={true}>
                {(value) => <div style={{ height: 40 }}>{String(value)}</div>}
              </AgentChangeTarget>
              <div style={{ height: 400 }} />
            </div>
            <div style={{ height: 400 }} />
          </AgentChange>
        </div>
      );
      return scenario === "strict setup" ? <StrictMode>{content}</StrictMode> : content;
    };
    const view = await render(pane(receipt));
    const outer = view.host.querySelector<HTMLElement>('[data-testid="outer"]')!;
    expect(outer.style.scrollPaddingBlockStart).not.toBe("11px");
    const replacement = scenario === "strict setup" ? null : { ...receipt, id: "no-targets", targets: [] };
    await view.rerender(pane(replacement));
    await expect.poll(() => outer.style.scrollPaddingBlockStart).toBe("11px");
  });

  it("ignores completion for an older receipt or a different queued setting", () => {
    const first = document.createElement("div");
    const second = document.createElement("div");
    document.body.append(first, second);
    hosts.push(first, second);
    const token = Symbol("receipt");
    const startSecond = vi.fn();
    const queue: ScrollQueue = {
      token,
      receipt: document.createElement("div"),
      pending: new Map([[first, vi.fn()], [second, startSecond]]),
      completed: new Set(),
      padding: new Map(),
      current: first,
      reduced: false,
      finish: vi.fn(),
    };
    completeScrollTarget(queue, first, Symbol("older receipt"));
    completeScrollTarget(queue, second, token);
    expect(queue.current).toBe(first);
    expect(queue.pending.size).toBe(2);
    expect(queue.completed.size).toBe(0);
    expect(startSecond).not.toHaveBeenCalled();
    completeScrollTarget(queue, first, token);
    expect(queue.current).toBe(second);
    expect(queue.completed.has(first)).toBe(true);
    expect(startSecond).toHaveBeenCalledOnce();
  });

  it.each(["display", "visibility"] as const)("skips a %s-hidden changed setting and continues to the next visible one", async (hiddenBy) => {
    const view = await render(
      <AgentChange change={{ ...receipt, targets: ["hidden", "visible"] }} onDismiss={() => {}}>
        <div style={hiddenBy === "display" ? { display: "none" } : { visibility: "hidden" }}>
          <AgentChangeTarget name="hidden" before={false} after={true}>{(value) => <span data-testid="hidden">{String(value)}</span>}</AgentChangeTarget>
        </div>
        <AgentChangeTarget name="visible" before={false} after={true}>{(value) => <span data-testid="visible">{String(value)}</span>}</AgentChangeTarget>
      </AgentChange>,
    );
    expect(view.host.querySelector('[data-testid="hidden"]')!.textContent).toBe("true");
    expect(observers[0]!.target).toBeUndefined();
    expect(observers[1]!.target).toBeDefined();
    expect(view.host.querySelector('[data-testid="visible"]')!.textContent).toBe("false");
    await act(() => observers[1]!.reveal());
    await expect.poll(() => view.host.querySelector('[data-testid="visible"]')!.textContent).toBe("true");
  });

  it("does not scroll a skipped setting when it is shown and motion changes", async () => {
    const pane = (shown: boolean, motion: "full" | "reduced") => (
      <OuroProvider motion={motion}>
        <AgentChange change={receipt} onDismiss={() => {}}>
          <div style={{ display: shown ? "block" : "none" }}>
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => <span data-testid="setting">{String(value)}</span>}
            </AgentChangeTarget>
          </div>
        </AgentChange>
      </OuroProvider>
    );
    const view = await render(pane(false, "full"));
    expect(view.host.querySelector('[data-testid="setting"]')!.textContent).toBe("true");
    await view.rerender(pane(true, "reduced"));
    expect(observers).toHaveLength(2);
    expect(observers[1]!.target).toBeUndefined();
    expect(vi.mocked(Element.prototype.scrollIntoView)).not.toHaveBeenCalled();
    expect(view.host.querySelector('[data-testid="setting"]')!.textContent).toBe("true");
  });

  it("waits for the first highlight to finish before scrolling the next changed setting", async () => {
    const view = await render(
      <AgentChange change={{ ...receipt, targets: ["one", "two"] }} onDismiss={() => {}}>
        <AgentChangeTarget name="one" before={false} after={true}>{(value) => <span data-testid="one">{String(value)}</span>}</AgentChangeTarget>
        <AgentChangeTarget name="two" before={false} after={true}>{(value) => <span data-testid="two">{String(value)}</span>}</AgentChangeTarget>
      </AgentChange>,
    );
    const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    const animation = highlight.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 10_000 });
    animation.pause();
    try {
      await act(() => observers[0]!.reveal());
      await expect.poll(() => view.host.querySelector('[data-testid="one"]')!.textContent).toBe("true");
      await act(async () => {
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      });
      expect(vi.mocked(Element.prototype.scrollIntoView)).toHaveBeenCalledTimes(1);
      expect(view.host.querySelector('[data-testid="two"]')!.textContent).toBe("false");
      animation.finish();
      await expect.poll(() => vi.mocked(Element.prototype.scrollIntoView).mock.calls.length).toBe(2);
    } finally {
      animation.cancel();
    }
  });

  it("continues to the next setting if the current one is removed while waiting", async () => {
    const pane = (showFirst: boolean) => (
      <AgentChange change={{ ...receipt, targets: ["one", "two"] }} onDismiss={() => {}}>
        {showFirst && <AgentChangeTarget name="one" before={false} after={true}>{(value) => <span>{String(value)}</span>}</AgentChangeTarget>}
        <AgentChangeTarget name="two" before={false} after={true}>{(value) => <span data-testid="two">{String(value)}</span>}</AgentChangeTarget>
      </AgentChange>
    );
    const view = await render(pane(true));
    const first = observers[0]!;
    const second = observers[1]!;
    expect(second.target).toBeUndefined();
    await view.rerender(pane(false));
    await expect.poll(() => vi.mocked(Element.prototype.scrollIntoView).mock.calls.length).toBe(2);
    expect(first.disconnected).toBe(true);
    expect(second.target?.contains(view.host.querySelector('[data-testid="two"]'))).toBe(true);
    await act(() => second.reveal());
    await expect.poll(() => view.host.querySelector('[data-testid="two"]')!.textContent).toBe("true");
  });

  it("keeps the current setting in place when a queued setting is removed", async () => {
    const target = (name: string) => (
      <AgentChangeTarget key={name} name={name} before={false} after={true}>
        {(value) => <span data-testid={name}>{String(value)}</span>}
      </AgentChangeTarget>
    );
    const pane = (showSecond: boolean) => (
      <AgentChange change={{ ...receipt, targets: ["one", "two", "three"] }} onDismiss={() => {}}>
        {target("one")}
        {showSecond && target("two")}
        {target("three")}
      </AgentChange>
    );
    const view = await render(pane(true));
    const first = observers[0]!;
    const third = observers[2]!;
    await view.rerender(pane(false));
    expect(first.observations).toBe(1);
    expect(third.target).toBeUndefined();
    expect(vi.mocked(Element.prototype.scrollIntoView)).toHaveBeenCalledTimes(1);
    await act(() => first.reveal());
    await expect.poll(() => third.target).toBeDefined();
  });

  it("does not scroll a returning target ahead of the current reduced-motion target", async () => {
    const pane = (firstName: string) => (
      <OuroProvider motion="reduced">
        <AgentChange change={{ ...receipt, targets: ["one", "two"] }} onDismiss={() => {}}>
          <AgentChangeTarget name={firstName} before={false} after={true}>{(value) => <span data-testid="one">{String(value)}</span>}</AgentChangeTarget>
          <AgentChangeTarget name="two" before={false} after={true}>{(value) => <span data-testid="two">{String(value)}</span>}</AgentChangeTarget>
        </AgentChange>
      </OuroProvider>
    );
    const view = await render(pane("one"));
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    expect(scroll).toHaveBeenCalledTimes(1);
    await view.rerender(pane("other"));
    await expect.poll(() => scroll.mock.calls.length).toBe(2);
    const current = scroll.mock.contexts[1];
    if (!(current instanceof Element)) throw new Error("the current scroll has no target element");
    expect(current.contains(view.host.querySelector('[data-testid="two"]'))).toBe(true);
    await view.rerender(pane("one"));
    expect(scroll).toHaveBeenCalledTimes(2);
  });

  it("does not advance past the next setting when a removed setting's highlight finishes", async () => {
    const pane = (showFirst: boolean) => (
      <AgentChange change={{ ...receipt, targets: ["one", "two", "three"] }} onDismiss={() => {}}>
        {showFirst && <AgentChangeTarget name="one" before={false} after={true}>{(value) => <span>{String(value)}</span>}</AgentChangeTarget>}
        <AgentChangeTarget name="two" before={false} after={true}>{(value) => <span data-testid="two">{String(value)}</span>}</AgentChangeTarget>
        <AgentChangeTarget name="three" before={false} after={true}>{(value) => <span data-testid="three">{String(value)}</span>}</AgentChangeTarget>
      </AgentChange>
    );
    const view = await render(pane(true));
    const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    const animations = vi.spyOn(highlight, "getAnimations");
    const animation = highlight.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 10_000 });
    animation.pause();
    try {
      await act(() => observers[0]!.reveal());
      await expect.poll(() => animations).toHaveBeenCalled();
      await view.rerender(pane(false));
      await expect.poll(() => vi.mocked(Element.prototype.scrollIntoView).mock.calls.length).toBe(2);
      animation.finish();
      await act(async () => { await Promise.resolve(); });
      expect(vi.mocked(Element.prototype.scrollIntoView)).toHaveBeenCalledTimes(2);
      expect(observers[1]!.observations).toBe(1);
      expect(view.host.querySelector('[data-testid="three"]')!.textContent).toBe("false");
      await act(() => observers[1]!.reveal());
      await expect.poll(() => vi.mocked(Element.prototype.scrollIntoView).mock.calls.length).toBe(3);
    } finally {
      animation.cancel();
    }
  });

  it("does not let an earlier highlight finish the same target after motion changes", async () => {
    const pane = (motion: "full" | "reduced") => (
      <OuroProvider motion={motion}>
        <AgentChange change={{ ...receipt, targets: ["one", "two"] }} onDismiss={() => {}}>
          <AgentChangeTarget name="one" before={false} after={true}>{(value) => <span data-testid="one">{String(value)}</span>}</AgentChangeTarget>
          <AgentChangeTarget name="two" before={false} after={true}>{(value) => <span data-testid="two">{String(value)}</span>}</AgentChangeTarget>
        </AgentChange>
      </OuroProvider>
    );
    const view = await render(pane("full"));
    const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    const animations = vi.spyOn(highlight, "getAnimations");
    const animation = highlight.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 10_000 });
    animation.pause();
    try {
      await act(() => observers[0]!.reveal());
      await expect.poll(() => view.host.querySelector('[data-testid="one"]')!.textContent).toBe("true");
      await expect.poll(() => animations.mock.calls.length).toBeGreaterThanOrEqual(2);
      await view.rerender(pane("reduced"));
      await expect.poll(() => observers.length).toBe(4);
      expect(observers[2]!.target).toBeDefined();
      expect(observers[3]!.target).toBeUndefined();
      const scrolls = vi.mocked(Element.prototype.scrollIntoView).mock.calls.length;
      animation.finish();
      await act(async () => { await Promise.resolve(); });
      expect(vi.mocked(Element.prototype.scrollIntoView)).toHaveBeenCalledTimes(scrolls);
      expect(observers[3]!.target).toBeUndefined();
      await act(() => observers[2]!.reveal());
      await expect.poll(() => observers[3]!.target).toBeDefined();
    } finally {
      animation.cancel();
    }
  });

  it("replays Select and Slider values as their targets come into view", async () => {
    const view = await render(
      <AgentChange change={{ ...receipt, targets: ["notifications", "volume"] }} onDismiss={() => {}} showingLabel={`Showing: ${receipt.summary}`}>
        <AgentChangeTarget name="notifications" before="quiet" after="loud">
          {(value) => <Select label="Notifications" name="notifications" value={value} onValueChange={() => {}} options={[{ value: "quiet", label: "Quiet" }, { value: "loud", label: "Loud" }]} />}
        </AgentChangeTarget>
        <AgentChangeTarget name="volume" before={20} after={80}>
          {(value) => <Slider label="Volume" name="volume" min={0} max={100} value={value} onValueChange={() => {}} />}
        </AgentChangeTarget>
      </AgentChange>,
    );
    const select = view.host.querySelector<HTMLElement>('[role="combobox"]')!;
    const slider = view.host.querySelector<HTMLInputElement>('input[type="range"]')!;
    expect(view.host.textContent).toContain(`Showing: ${receipt.summary}`);
    expect(select.textContent).toContain("Quiet");
    expect(slider.value).toBe("20");
    await act(() => observers[0]!.reveal());
    await expect.poll(() => select.textContent).toContain("Loud");
    expect(slider.value).toBe("20");
    expect(view.host.textContent).toContain(`Showing: ${receipt.summary}`);
    await expect.poll(() => vi.mocked(Element.prototype.scrollIntoView).mock.calls.length).toBe(2);
    await act(() => observers[1]!.reveal());
    await expect.poll(() => slider.value).toBe("80");
    await expect.poll(() => view.host.textContent).not.toContain("Showing:");
  });

  it("brings distant changed targets into view in turn without moving focus", async () => {
    vi.unstubAllGlobals();
    vi.mocked(Element.prototype.scrollIntoView).mockRestore();
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    hosts.push(elsewhere);
    elsewhere.focus();
    const view = await render(
      <div data-testid="scroller" style={{ height: 140, overflowY: "auto" }}>
        <AgentChange change={{ ...receipt, targets: ["one", "two"] }} onDismiss={() => {}}>
          <AgentChangeTarget name="one" before={false} after={true}>{(value) => <span data-testid="one">{String(value)}</span>}</AgentChangeTarget>
          <div style={{ height: 500 }} />
          <AgentChangeTarget name="two" before={false} after={true}>{(value) => <span data-testid="two">{String(value)}</span>}</AgentChangeTarget>
        </AgentChange>
      </div>,
    );
    await expect.poll(() => view.host.querySelector('[data-testid="one"]')!.textContent).toBe("true");
    await expect.poll(() => view.host.querySelector('[data-testid="two"]')!.textContent).toBe("true");
    expect(view.host.querySelector<HTMLElement>('[data-testid="scroller"]')!.scrollTop).toBeGreaterThan(0);
    expect(document.activeElement).toBe(elsewhere);
  });

  it("replays concurrent receipts that share an outer snapping scrollport", async () => {
    vi.unstubAllGlobals();
    vi.mocked(Element.prototype.scrollIntoView).mockRestore();
    const view = await render(
      <div style={{ height: 220, overflowY: "auto", scrollSnapType: "y mandatory" }}>
        <AgentChange change={{ ...receipt, id: "first", targets: ["first"] }} onDismiss={() => {}}>
          <div style={{ height: 140, overflowY: "auto", scrollSnapType: "y mandatory", scrollSnapAlign: "start" }}>
            <div style={{ height: 400 }} />
            <AgentChangeTarget name="first" before={false} after={true}>
              {(value) => <div data-testid="first" style={{ height: 40 }}>{String(value)}</div>}
            </AgentChangeTarget>
          </div>
        </AgentChange>
        <div style={{ height: 400 }} />
        <AgentChange change={{ ...receipt, id: "second", targets: ["second"] }} onDismiss={() => {}}>
          <div style={{ height: 140, overflowY: "auto", scrollSnapType: "y mandatory", scrollSnapAlign: "start" }}>
            <div style={{ height: 400 }} />
            <AgentChangeTarget name="second" before={false} after={true}>
              {(value) => <div data-testid="second" style={{ height: 40 }}>{String(value)}</div>}
            </AgentChangeTarget>
          </div>
        </AgentChange>
      </div>,
    );
    await expect.poll(() => view.host.querySelector('[data-testid="first"]')!.textContent).toBe("true");
    await expect.poll(() => view.host.querySelector('[data-testid="second"]')!.textContent).toBe("true");
  });

  it("starts receipts in independent scrollports without waiting for each other", async () => {
    const unit = (name: string) => (
      <div style={{ height: 120, overflowY: "auto" }}>
        <AgentChange change={{ ...receipt, id: name, targets: [name] }} onDismiss={() => {}}>
          <div style={{ height: 300 }} />
          <AgentChangeTarget name={name} before={false} after={true}>{(value) => <span>{String(value)}</span>}</AgentChangeTarget>
        </AgentChange>
      </div>
    );
    await render(<div style={{ display: "flex", height: 120 }}>{unit("one")}{unit("two")}</div>);
    expect(vi.mocked(Element.prototype.scrollIntoView)).toHaveBeenCalledTimes(2);
    expect(observers[0]!.target).toBeDefined();
    expect(observers[1]!.target).toBeDefined();
  });

  it("unblocks a waiting receipt when the earlier one is dismissed", async () => {
    const pane = (first: boolean) => (
      <div style={{ height: 120, overflowY: "auto" }}>
        <AgentChange change={first ? { ...receipt, id: "first", targets: ["first"] } : null} onDismiss={() => {}}>
          <div style={{ height: 300 }} />
          <AgentChangeTarget name="first" before={false} after={true}>{(value) => <span>{String(value)}</span>}</AgentChangeTarget>
        </AgentChange>
        <AgentChange change={{ ...receipt, id: "second", targets: ["second"] }} onDismiss={() => {}}>
          <div style={{ height: 300 }} />
          <AgentChangeTarget name="second" before={false} after={true}>{(value) => <span data-testid="second">{String(value)}</span>}</AgentChangeTarget>
        </AgentChange>
      </div>
    );
    const view = await render(pane(true));
    expect(observers[1]!.target).toBeUndefined();
    await view.rerender(pane(false));
    await expect.poll(() => observers[1]!.target).toBeDefined();
    await act(() => observers[1]!.reveal());
    await expect.poll(() => view.host.querySelector('[data-testid="second"]')!.textContent).toBe("true");
  });

  it("unblocks a waiting receipt when the active target is removed but its receipt remains", async () => {
    const pane = (firstTarget: boolean) => (
      <div style={{ height: 120, overflowY: "auto" }}>
        <AgentChange change={{ ...receipt, id: "first", targets: ["first"] }} onDismiss={() => {}}>
          <div style={{ height: 300 }} />
          {firstTarget && <AgentChangeTarget name="first" before={false} after={true}>{(value) => <span>{String(value)}</span>}</AgentChangeTarget>}
        </AgentChange>
        <AgentChange change={{ ...receipt, id: "second", targets: ["second"] }} onDismiss={() => {}}>
          <div style={{ height: 300 }} />
          <AgentChangeTarget name="second" before={false} after={true}>{(value) => <span data-testid="second">{String(value)}</span>}</AgentChangeTarget>
        </AgentChange>
      </div>
    );
    const view = await render(pane(true));
    expect(observers[1]!.target).toBeUndefined();
    await view.rerender(pane(false));
    await expect.poll(() => observers[1]!.target).toBeDefined();
    await act(() => observers[1]!.reveal());
    await expect.poll(() => view.host.querySelector('[data-testid="second"]')!.textContent).toBe("true");
  });

  it("starts a replacement receipt without waiting for the old receipt's deferred cleanup", async () => {
    const nativeQueueMicrotask = window.queueMicrotask.bind(window);
    const deferred: VoidFunction[] = [];
    const schedule = vi.spyOn(window, "queueMicrotask").mockImplementation((callback) => {
      if ((new Error().stack ?? "").includes("/agent-change.tsx:")) deferred.push(callback);
      else nativeQueueMicrotask(callback);
    });
    const pane = (change: AgentChangeReceipt) => (
      <div style={{ height: 120, overflowY: "auto" }}>
        <AgentChange change={change} onDismiss={() => {}}>
          <div style={{ height: 300 }} />
          <AgentChangeTarget name="agent-chat" before={false} after={true}>{(value) => <span>{String(value)}</span>}</AgentChangeTarget>
        </AgentChange>
      </div>
    );
    try {
      const view = await render(pane(receipt));
      await view.rerender(pane({ ...receipt, id: "replacement" }));
      expect(deferred.length).toBeGreaterThan(0);
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2);
      expect(observers[1]!.target).toBeDefined();
    } finally {
      schedule.mockRestore();
      deferred.forEach((callback) => callback());
    }
  });

  it.each([
    { overflow: "auto", width: 80, height: 300, shared: true },
    { overflow: "auto", width: 300, height: 80, shared: true },
    { overflow: "visible", width: 80, height: 300, shared: false },
    { overflow: "visible", width: 300, height: 80, shared: false },
    { overflow: "auto", width: 80, height: 80, shared: false },
  ])("shares a scroll lock only for a scrollable $overflow ancestor ($width by $height)", ({ overflow, width, height, shared }) => {
    vi.spyOn(document, "scrollingElement", "get").mockReturnValue(null);
    const { targets } = scrollFixture(overflow, width, height);
    const first = vi.fn();
    const second = vi.fn();
    const firstQueue = makeScrollQueue(targets[0]!, first);
    const secondQueue = makeScrollQueue(targets[1]!, second);
    try {
      scrollNext(firstQueue);
      scrollNext(secondQueue);
      expect(first).toHaveBeenCalledOnce();
      expect(second).toHaveBeenCalledTimes(shared ? 0 : 1);
      releaseScroll(firstQueue);
      expect(second).toHaveBeenCalledOnce();
    } finally {
      releaseScroll(firstQueue);
      releaseScroll(secondQueue);
    }
  });

  it("does not share the document root's lock when it is not the scrolling element", () => {
    const root = document.documentElement;
    const overflow = root.style.getPropertyValue("overflow-y");
    const priority = root.style.getPropertyPriority("overflow-y");
    root.style.setProperty("overflow-y", "auto");
    vi.spyOn(root, "clientHeight", "get").mockReturnValue(100);
    vi.spyOn(root, "scrollHeight", "get").mockReturnValue(300);
    vi.spyOn(document, "scrollingElement", "get").mockReturnValue(null);
    const firstTarget = scrollFixture("auto", 80, 300).targets[0]!;
    const secondTarget = scrollFixture("auto", 80, 300).targets[0]!;
    const first = vi.fn();
    const second = vi.fn();
    const firstQueue = makeScrollQueue(firstTarget, first);
    const secondQueue = makeScrollQueue(secondTarget, second);
    try {
      scrollNext(firstQueue);
      scrollNext(secondQueue);
      expect(first).toHaveBeenCalledOnce();
      expect(second).toHaveBeenCalledOnce();
    } finally {
      releaseScroll(firstQueue);
      releaseScroll(secondQueue);
      root.style.setProperty("overflow-y", overflow, priority);
    }
  });

  it.each(["vertical", "horizontal"])("shares the document's %s scroll lock across otherwise independent panes", (axis) => {
    const documentScroller = document.createElement("div");
    Object.defineProperties(documentScroller, {
      clientWidth: { value: 100 },
      clientHeight: { value: 100 },
      scrollWidth: { value: axis === "horizontal" ? 300 : 100 },
      scrollHeight: { value: axis === "vertical" ? 300 : 100 },
    });
    vi.spyOn(document, "scrollingElement", "get").mockReturnValue(documentScroller);
    const { targets } = scrollFixture("visible", 80, 80);
    const first = vi.fn();
    const second = vi.fn();
    const firstQueue = makeScrollQueue(targets[0]!, first);
    const secondQueue = makeScrollQueue(targets[1]!, second);
    try {
      scrollNext(firstQueue);
      scrollNext(secondQueue);
      expect(first).toHaveBeenCalledOnce();
      expect(second).not.toHaveBeenCalled();
      releaseScroll(firstQueue);
      expect(second).toHaveBeenCalledOnce();
    } finally {
      releaseScroll(firstQueue);
      releaseScroll(secondQueue);
    }
  });

  it("cancels waiting scrolls without unlocking another target or restarting an old request", () => {
    vi.spyOn(document, "scrollingElement", "get").mockReturnValue(null);
    const { targets } = scrollFixture("auto", 80, 300);
    const starts = [vi.fn(), vi.fn(), vi.fn()];
    const first = makeScrollQueue(targets[0]!, starts[0]!);
    const second = makeScrollQueue(targets[1]!, starts[1]!);
    const third = makeScrollQueue(targets[2]!, starts[2]!);
    const queues = [first, second, third];
    try {
      queues.forEach(scrollNext);
      expect(starts.map((start) => start.mock.calls.length)).toEqual([1, 0, 0]);
      scrollNext(second);
      releaseScroll(first, targets[2]);
      expect(starts.map((start) => start.mock.calls.length)).toEqual([1, 0, 0]);
      releaseScroll(second, targets[1]);
      releaseScroll(first, targets[0]);
      expect(starts.map((start) => start.mock.calls.length)).toEqual([1, 0, 1]);
      scrollNext(first);
      expect(starts[0]).toHaveBeenCalledOnce();
      releaseScroll(third);
      expect(starts[0]).toHaveBeenCalledTimes(2);
      releaseScroll(third);
    } finally {
      queues.forEach((queue) => releaseScroll(queue));
    }
  });

  it("skips a removed waiting target and lets it be registered again", () => {
    vi.spyOn(document, "scrollingElement", "get").mockReturnValue(null);
    const { targets } = scrollFixture("auto", 80, 300);
    const starts = [vi.fn(), vi.fn(), vi.fn()];
    const first = makeScrollQueue(targets[0]!, starts[0]!);
    const removed = makeScrollQueue(targets[1]!, starts[1]!);
    const third = makeScrollQueue(targets[2]!, starts[2]!);
    const queues = [first, removed, third];
    try {
      queues.forEach(scrollNext);
      removed.pending.delete(targets[1]!);
      removed.current = null;
      releaseScroll(first);
      expect(starts.map((start) => start.mock.calls.length)).toEqual([1, 0, 1]);
      removed.pending.set(targets[1]!, starts[1]!);
      scrollNext(removed);
      releaseScroll(third);
      expect(starts.map((start) => start.mock.calls.length)).toEqual([1, 1, 1]);
    } finally {
      queues.forEach((queue) => releaseScroll(queue));
    }
  });

  it("releases the shared scroll lock when a waiting target fails to start", () => {
    vi.spyOn(document, "scrollingElement", "get").mockReturnValue(null);
    const { targets } = scrollFixture("auto", 80, 300);
    const starts = [vi.fn(), vi.fn(() => { throw new Error("start failed"); }), vi.fn()];
    const queues = targets.map((target, index) => makeScrollQueue(target, starts[index]!));
    try {
      queues.forEach(scrollNext);
      expect(() => releaseScroll(queues[0]!)).toThrow("start failed");
      expect(starts.map((start) => start.mock.calls.length)).toEqual([1, 1, 1]);
    } finally {
      queues.forEach((queue) => releaseScroll(queue));
    }
  });

  it("updates an active scroll without rescrolling, except when reduced motion takes effect", () => {
    vi.spyOn(document, "scrollingElement", "get").mockReturnValue(null);
    const { targets } = scrollFixture("auto", 80, 300);
    const start = vi.fn();
    const queue = makeScrollQueue(targets[0]!, start);
    try {
      scrollNext(queue);
      scrollNext(queue);
      expect(start).toHaveBeenCalledTimes(2);
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledOnce();
      queue.reduced = true;
      scrollNext(queue);
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2);
      expect(vi.mocked(Element.prototype.scrollIntoView).mock.calls.at(-1)?.[0]).toMatchObject({ behavior: "instant" });
      queue.reduced = false;
      scrollNext(queue);
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2);
    } finally {
      releaseScroll(queue);
    }
  });

  it("releases an old target before starting another in the same queue", () => {
    vi.spyOn(document, "scrollingElement", "get").mockReturnValue(null);
    const { targets } = scrollFixture("auto", 80, 300);
    const first = vi.fn();
    const second = vi.fn();
    const queue = makeScrollQueue(targets[0]!, first);
    try {
      scrollNext(queue);
      queue.pending.delete(targets[0]!);
      queue.pending.set(targets[1]!, second);
      scrollNext(queue);
      expect(second).toHaveBeenCalledOnce();
      expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts.at(-1)).toBe(targets[1]);
    } finally {
      releaseScroll(queue);
    }
  });

  it("allows an independent scroll to retry after its start callback throws", () => {
    vi.spyOn(document, "scrollingElement", "get").mockReturnValue(null);
    const { targets } = scrollFixture("visible", 80, 80);
    const start = vi.fn().mockImplementationOnce(() => { throw new Error("start failed"); });
    const queue = makeScrollQueue(targets[0]!, start);
    try {
      expect(() => scrollNext(queue)).toThrow("start failed");
      scrollNext(queue);
      expect(start).toHaveBeenCalledTimes(2);
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2);
    } finally {
      releaseScroll(queue);
    }
  });

  it("keeps the receipt and target visible together when scrolling a pane", async () => {
    vi.unstubAllGlobals();
    vi.mocked(Element.prototype.scrollIntoView).mockRestore();
    const view = await render(
      <div data-testid="scroller" style={{ height: 240, overflowY: "auto" }}>
        <AgentChange change={receipt} onDismiss={() => {}}>
          <div style={{ height: 600 }} />
          <AgentChangeTarget name="agent-chat" before={false} after={true}>
            {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={() => {}} />}
          </AgentChangeTarget>
        </AgentChange>
      </div>,
    );
    const scroller = view.host.querySelector<HTMLElement>('[data-testid="scroller"]')!;
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    const dismiss = view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!;
    await expect.poll(() => control.getAttribute("aria-checked")).toBe("true");
    const viewport = scroller.getBoundingClientRect();
    const button = dismiss.getBoundingClientRect();
    const setting = control.getBoundingClientRect();
    expect(button.top).toBeGreaterThanOrEqual(viewport.top);
    expect(button.bottom).toBeLessThanOrEqual(viewport.bottom);
    expect(setting.top).toBeGreaterThanOrEqual(button.bottom);
    expect(setting.bottom).toBeLessThanOrEqual(viewport.bottom);
  });

  it("keeps an upward-scrolled target below the sticky receipt", async () => {
    vi.unstubAllGlobals();
    vi.mocked(Element.prototype.scrollIntoView).mockRestore();
    const pane = (change: AgentChangeReceipt | null, after: boolean) => (
      <div data-testid="scroller" style={{ height: 200, overflowY: "auto" }}>
        <AgentChange change={change} onDismiss={() => {}}>
          <div style={{ height: 100 }} />
          <AgentChangeTarget name="agent-chat" before={false} after={after}>
            {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={() => {}} />}
          </AgentChangeTarget>
          <div style={{ height: 900 }} />
        </AgentChange>
      </div>
    );
    const view = await render(pane(null, false));
    const scroller = view.host.querySelector<HTMLElement>('[data-testid="scroller"]')!;
    scroller.scrollTop = 600;
    await view.rerender(pane(receipt, true));
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    const dismiss = view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!;
    await expect.poll(() => control.getAttribute("aria-checked")).toBe("true");
    const viewport = scroller.getBoundingClientRect();
    const button = dismiss.getBoundingClientRect();
    const setting = control.getBoundingClientRect();
    expect(button.top).toBeGreaterThanOrEqual(viewport.top);
    expect(setting.top).toBeGreaterThanOrEqual(button.bottom);
    expect(setting.bottom).toBeLessThanOrEqual(viewport.bottom);
  });

  it("keeps the changed row clear of the sticky receipt when scrolling upward", async () => {
    vi.unstubAllGlobals();
    vi.mocked(Element.prototype.scrollIntoView).mockRestore();
    const pane = (change: AgentChangeReceipt | null) => (
      <div data-testid="scroller" style={{ height: 200, overflowY: "auto" }}>
        <AgentChange change={change} onDismiss={() => {}}>
          <div style={{ height: 100 }} />
          <AgentChangeTarget name="agent-chat" before={false} after={true}>
            {(value) => <div data-testid="setting" style={{ height: 40 }}>{String(value)}</div>}
          </AgentChangeTarget>
          <div style={{ height: 900 }} />
        </AgentChange>
      </div>
    );
    const view = await render(pane(null));
    const scroller = view.host.querySelector<HTMLElement>('[data-testid="scroller"]')!;
    scroller.scrollTop = scroller.scrollHeight;
    await view.rerender(pane(receipt));
    const setting = view.host.querySelector<HTMLElement>('[data-testid="setting"]')!;
    await expect.poll(() => setting.textContent).toBe("true");
    const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    const style = getComputedStyle(highlight);
    const outset = Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
    const line = view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!.closest<HTMLElement>(".sticky")!;
    expect(highlight.getBoundingClientRect().top - outset).toBeGreaterThanOrEqual(line.getBoundingClientRect().bottom);
  });

  it("waits for a scrolling setting to be fully visible before showing its new value", async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    vi.unstubAllGlobals();
    vi.mocked(Element.prototype.scrollIntoView).mockRestore();
    const pane = (change: AgentChangeReceipt | null, after: boolean) => (
      <div data-testid="scroller" style={{ height: 140, overflowY: "auto" }}>
        <AgentChange change={change} onDismiss={() => {}}>
          <div style={{ height: 600 }} />
          <AgentChangeTarget name="agent-chat" before={false} after={after}>
            {(value) => <div data-testid="setting" style={{ height: 120 }}>{String(value)}</div>}
          </AgentChangeTarget>
        </AgentChange>
      </div>
    );
    const view = await render(pane(null, false));
    const scroller = view.host.querySelector<HTMLElement>('[data-testid="scroller"]')!;
    const setting = view.host.querySelector<HTMLElement>('[data-testid="setting"]')!;
    const line = () => view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!.closest<HTMLElement>(".sticky")!;
    let visibleWhenChanged = false;
    let lineCoversSetting = true;
    let geometry = "";
    const watch = new MutationObserver(() => {
      if (setting.textContent !== "true") return;
      const bounds = setting.getBoundingClientRect();
      const viewport = scroller.getBoundingClientRect();
      const receipt = line().getBoundingClientRect();
      visibleWhenChanged = bounds.top >= viewport.top && bounds.bottom <= viewport.bottom;
      lineCoversSetting = receipt.bottom > bounds.top && receipt.top < bounds.bottom;
      geometry = JSON.stringify({ top: bounds.top - viewport.top, bottom: bounds.bottom - viewport.bottom, scrollTop: scroller.scrollTop });
    });
    watch.observe(setting, { characterData: true, childList: true, subtree: true });
    try {
      await view.rerender(pane(receipt, true));
      await expect.poll(() => setting.textContent).toBe("true");
      expect(visibleWhenChanged, geometry).toBe(true);
      expect(lineCoversSetting).toBe(false);
      await view.rerender(pane({ ...receipt, id: "another", targets: [] }, true));
      expect(getComputedStyle(line()).position).toBe("sticky");
    } finally {
      watch.disconnect();
    }
  });

  it("does not reserve receipt space inside a nested scrollport that does not contain it", async () => {
    vi.unstubAllGlobals();
    vi.mocked(Element.prototype.scrollIntoView).mockRestore();
    const view = await render(
      <AgentChange change={receipt} onDismiss={() => {}}>
        <div data-testid="scroller" style={{ height: 140, overflowY: "auto" }}>
          <div style={{ height: 600 }} />
          <AgentChangeTarget name="agent-chat" before={false} after={true}>
            {(value) => <div data-testid="setting" style={{ height: 120 }}>{String(value)}</div>}
          </AgentChangeTarget>
        </div>
      </AgentChange>,
    );
    const scroller = view.host.querySelector<HTMLElement>('[data-testid="scroller"]')!;
    const setting = view.host.querySelector<HTMLElement>('[data-testid="setting"]')!;
    await expect.poll(() => setting.textContent).toBe("true");
    const viewport = scroller.getBoundingClientRect();
    const bounds = setting.getBoundingClientRect();
    expect(bounds.top).toBeGreaterThanOrEqual(viewport.top);
    expect(bounds.bottom).toBeLessThanOrEqual(viewport.bottom);
    const line = view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!.closest<HTMLElement>(".sticky")!;
    expect(getComputedStyle(line).position).toBe("sticky");
  });

  it("keeps the whole row highlight inside a scrolling viewport", async () => {
    vi.unstubAllGlobals();
    vi.mocked(Element.prototype.scrollIntoView).mockRestore();
    const view = await render(
      <AgentChange change={receipt} onDismiss={() => {}}>
        <div data-testid="scroller" style={{ height: 140, overflowY: "auto" }}>
          <div style={{ height: 600 }} />
          <AgentChangeTarget name="agent-chat" before={false} after={true}>
            {(value) => <div data-testid="setting" style={{ height: 60 }}>{String(value)}</div>}
          </AgentChangeTarget>
          <div style={{ height: 300 }} />
        </div>
      </AgentChange>,
    );
    const scroller = view.host.querySelector<HTMLElement>('[data-testid="scroller"]')!;
    const setting = view.host.querySelector<HTMLElement>('[data-testid="setting"]')!;
    const target = setting.parentElement!.parentElement!;
    const highlight = target.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    await expect.poll(() => setting.textContent).toBe("true");
    const viewport = scroller.getBoundingClientRect();
    const bounds = target.getBoundingClientRect();
    const style = getComputedStyle(highlight);
    const outset = Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
    expect(bounds.top - outset).toBeGreaterThanOrEqual(viewport.top);
    expect(bounds.bottom + outset).toBeLessThanOrEqual(viewport.bottom);
  });

  it.each([
    { padding: 0, shared: false, minHeight: 0 },
    { padding: 12, shared: false, minHeight: 0 },
    { padding: 0, shared: true, minHeight: 0 },
    { padding: 12, shared: true, minHeight: 0 },
    { padding: 0, shared: false, minHeight: 110 },
    { padding: 12, shared: true, minHeight: 110 },
  ])("keeps a snapping highlight visible with $padding px scroll padding, shared receipt $shared and row height $minHeight", async ({ padding, shared, minHeight }) => {
    vi.unstubAllGlobals();
    vi.mocked(Element.prototype.scrollIntoView).mockRestore();
    const originalViewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(390, 844);
    try {
      const row = { scrollSnapAlign: "start", borderBottom: "1px solid", paddingBottom: 12, minHeight, boxSizing: "border-box" } as const;
      const layout = "grid-cols-[minmax(0,1fr)_auto] [&>[data-slot=switch]]:col-start-2 [&>[data-slot=switch]]:row-start-1 [&>[data-slot=field-label-wrap]]:col-start-1 [&>[data-slot=field-description]]:col-start-1";
      const scrollerStyle = { width: 326, height: 160, boxSizing: "border-box", overflowY: "auto", paddingInline: 12, paddingBlockStart: 12, paddingBlockEnd: 112, scrollPaddingBlockStart: padding, scrollPaddingBlockEnd: 24, scrollSnapType: "y mandatory", scrollbarWidth: "thin", scrollbarGutter: "stable" } as const;
      const settings = (
        <div style={{ display: "grid", gap: 16 }}>
          <div style={row}><Switch className={layout} label="Suggestions" description="Suggest next steps as you work." defaultChecked /></div>
          <div style={row}><Switch className={layout} label="Saved context" description="Remember useful details between tasks." defaultChecked /></div>
          <div style={row}>
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => <Switch className={layout} label="Task alerts" description="Notify me when a task finishes." checked={value} onCheckedChange={() => {}} />}
            </AgentChangeTarget>
          </div>
          <div style={{ scrollSnapAlign: "start" }}><Switch className={layout} label="Search" description="Include your conversations in search." defaultChecked /></div>
        </div>
      );
      const pane = (
        <AgentChange change={receipt} onDismiss={() => {}}>
          {shared ? settings : <div data-testid="scroller" style={scrollerStyle}>{settings}</div>}
        </AgentChange>
      );
      const view = await render(shared ? <div data-testid="scroller" style={scrollerStyle}>{pane}</div> : pane);
      const scroller = view.host.querySelector<HTMLElement>('[data-testid="scroller"]')!;
      const setting = view.host.querySelector<HTMLElement>('[data-ouro-control="switch"][role="switch"][aria-checked="false"]')!;
      const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
      await expect.poll(() => setting.getAttribute("aria-checked")).toBe("true");
      const viewport = scroller.getBoundingClientRect();
      const bounds = highlight.getBoundingClientRect();
      const style = getComputedStyle(highlight);
      const outset = Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
      const line = view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!.closest<HTMLElement>(".sticky")!;
      expect(bounds.top - outset).toBeGreaterThanOrEqual(shared ? line.getBoundingClientRect().bottom : viewport.top);
      expect(bounds.bottom + outset).toBeLessThanOrEqual(viewport.bottom);
      expect(getComputedStyle(scroller).scrollSnapType).toContain("mandatory");
      expect(getComputedStyle(scroller).scrollPaddingBlockStart).toBe(`${padding}px`);
    } finally {
      await page.viewport(originalViewport.width, originalViewport.height);
    }
  });

  it("does not recenter a snapping setting that is already visible", async () => {
    vi.unstubAllGlobals();
    vi.mocked(Element.prototype.scrollIntoView).mockRestore();
    const scrollIntoView = Element.prototype.scrollIntoView;
    const calls: { scrollTop: number; targetTop: number; receiptBottom: number; options: ScrollIntoViewOptions | boolean | undefined }[] = [];
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element, options) {
      const scroller = this.closest<HTMLElement>('[data-testid="scroller"]')!;
      const line = scroller.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!.closest<HTMLElement>(".sticky")!;
      calls.push({ scrollTop: scroller.scrollTop, targetTop: this.getBoundingClientRect().top, receiptBottom: line.getBoundingClientRect().bottom, options });
      scrollIntoView.call(this, options);
    });
    const pane = (change: AgentChangeReceipt | null) => (
      <div data-testid="scroller" style={{ height: 240, overflowY: "auto", scrollSnapType: "y mandatory" }}>
        <div style={{ height: 1, scrollSnapAlign: "start" }} />
        <AgentChange change={change} onDismiss={() => {}}>
          <div style={{ height: 30 }} />
          <AgentChangeTarget name="agent-chat" before={false} after={true}>
            {(value) => <div data-testid="setting" style={{ height: 40 }}>{String(value)}</div>}
          </AgentChangeTarget>
          <div style={{ height: 500, scrollSnapAlign: "start" }} />
        </AgentChange>
      </div>
    );
    const view = await render(pane(null));
    const scroller = view.host.querySelector<HTMLElement>('[data-testid="scroller"]')!;
    const initial = scroller.scrollTop;
    await view.rerender(pane(receipt));
    await expect.poll(() => view.host.querySelector('[data-testid="setting"]')!.textContent).toBe("true");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.targetTop).toBeGreaterThanOrEqual(calls[0]!.receiptBottom);
    expect(calls[0]!.options).toMatchObject({ block: "nearest" });
    expect(Math.abs(scroller.scrollTop - initial)).toBeLessThanOrEqual(1);
    expect(getComputedStyle(scroller).scrollSnapType).toContain("mandatory");
  });

  it("keeps a setting unobscured when the new receipt moves a browser's snap point", async () => {
    vi.unstubAllGlobals();
    vi.mocked(Element.prototype.scrollIntoView).mockRestore();
    const pane = (change: AgentChangeReceipt | null) => (
      <div data-testid="scroller" style={{ height: 240, overflowY: "auto", scrollSnapType: "y mandatory" }}>
        <AgentChange change={change} onDismiss={() => {}}>
          <div style={{ height: 30, scrollSnapAlign: "start" }} />
          <AgentChangeTarget name="agent-chat" before={false} after={true}>
            {(value) => <div data-testid="setting" style={{ height: 40 }}>{String(value)}</div>}
          </AgentChangeTarget>
          <div style={{ height: 500, scrollSnapAlign: "start" }} />
        </AgentChange>
      </div>
    );
    const view = await render(pane(null));
    const setting = view.host.querySelector<HTMLElement>('[data-testid="setting"]')!;
    const line = () => view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!.closest<HTMLElement>(".sticky")!;
    let gapAtChange: number | undefined;
    const watch = new MutationObserver(() => {
      if (setting.textContent === "true") gapAtChange = setting.getBoundingClientRect().top - line().getBoundingClientRect().bottom;
    });
    watch.observe(setting, { childList: true, characterData: true, subtree: true });
    try {
      await view.rerender(pane(receipt));
      await expect.poll(() => setting.textContent).toBe("true");
      await expect.poll(() => setting.getBoundingClientRect().top - line().getBoundingClientRect().bottom).toBeGreaterThanOrEqual(0);
      expect(gapAtChange).toBeGreaterThanOrEqual(0);
    } finally {
      watch.disconnect();
    }
  });

  it("keeps a nested target below the receipt when an outer scrollport moves upward", async () => {
    vi.unstubAllGlobals();
    vi.mocked(Element.prototype.scrollIntoView).mockRestore();
    const pane = (change: AgentChangeReceipt | null) => (
      <div data-testid="outer" style={{ height: 220, overflowY: "auto" }}>
        <AgentChange change={change} onDismiss={() => {}}>
          <div style={{ height: 400 }} />
          <div data-testid="inner" style={{ height: 140, overflowY: "auto" }}>
            <div style={{ height: 400 }} />
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => <div data-testid="nested-setting" style={{ height: 70 }}>{String(value)}</div>}
            </AgentChangeTarget>
          </div>
          <div style={{ height: 600 }} />
        </AgentChange>
      </div>
    );
    for (const padding of ["", "11px"]) {
      const view = await render(pane(null));
      const outer = view.host.querySelector<HTMLElement>('[data-testid="outer"]')!;
      outer.style.scrollPaddingBlockStart = padding;
      outer.scrollTop = outer.scrollHeight;
      await view.rerender(pane(receipt));
      const setting = view.host.querySelector<HTMLElement>('[data-testid="nested-setting"]')!;
      const line = view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!.closest<HTMLElement>(".sticky")!;
      await expect.poll(() => setting.textContent).toBe("true");
      const viewport = outer.getBoundingClientRect();
      const bounds = setting.getBoundingClientRect();
      expect(bounds.top).toBeGreaterThanOrEqual(line.getBoundingClientRect().bottom);
      expect(bounds.bottom).toBeLessThanOrEqual(viewport.bottom);
      expect(outer.style.scrollPaddingBlockStart).toBe(padding);
    }
  });

  it.each([
    { innerSnap: "none", padding: "", strict: false, editPadding: false, replayAgain: false },
    { innerSnap: "y mandatory", padding: "11px", strict: false, editPadding: false, replayAgain: true },
    { innerSnap: "none", padding: "", strict: true, editPadding: false, replayAgain: false },
    { innerSnap: "none", padding: "11px", strict: false, editPadding: true, replayAgain: false },
  ] as const)("keeps a nested setting below the snapping receipt with $innerSnap inner snap, $padding padding, strict $strict, later edit $editPadding and second receipt $replayAgain", async ({ innerSnap, padding, strict, editPadding, replayAgain }) => {
    vi.unstubAllGlobals();
    vi.mocked(Element.prototype.scrollIntoView).mockRestore();
    const pane = (change: AgentChangeReceipt | null) => {
      const content = (
        <div data-testid="outer" style={{ height: 220, overflowY: "auto", scrollSnapType: "y mandatory" }}>
          <AgentChange change={change} onDismiss={() => {}}>
            <div style={{ height: 400, scrollSnapAlign: "start" }} />
            <div data-testid="inner" style={{ height: 140, overflowY: "auto", scrollSnapAlign: "start", scrollSnapType: innerSnap }}>
              <AgentChangeTarget name="agent-chat" before={false} after={true}>
                {(value) => <div data-testid="setting" style={{ height: 50 }}>{String(value)}</div>}
              </AgentChangeTarget>
              <div style={{ height: 400, scrollSnapAlign: "start" }} />
            </div>
            <div style={{ height: 600, scrollSnapAlign: "start" }} />
          </AgentChange>
        </div>
      );
      return strict ? <StrictMode>{content}</StrictMode> : content;
    };
    const view = await render(pane(null));
    const outer = view.host.querySelector<HTMLElement>('[data-testid="outer"]')!;
    outer.style.scrollPaddingBlockStart = padding;
    outer.scrollTop = outer.scrollHeight;
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    await view.rerender(pane(receipt));
    const setting = view.host.querySelector<HTMLElement>('[data-testid="setting"]')!;
    await expect.poll(() => setting.textContent).toBe("true");
    const line = view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!.closest<HTMLElement>(".sticky")!;
    expect(setting.getBoundingClientRect().top).toBeGreaterThanOrEqual(line.getBoundingClientRect().bottom);
    expect(setting.getBoundingClientRect().bottom).toBeLessThanOrEqual(outer.getBoundingClientRect().bottom);
    expect(getComputedStyle(outer).scrollSnapType).toContain("mandatory");
    if (replayAgain) {
      await view.rerender(pane({ ...receipt, id: "another" }));
      await expect.poll(() => setting.textContent).toBe("true");
    }
    if (editPadding) outer.style.scrollPaddingBlockStart = "73px";
    await view.rerender(pane(null));
    await expect.poll(() => outer.style.scrollPaddingBlockStart).toBe(editPadding ? "73px" : padding);
  });

  it.each([
    { dismissFirst: true, edit: "none", priority: "" },
    { dismissFirst: false, edit: "none", priority: "" },
    { dismissFirst: true, edit: "none", priority: "important" },
    { dismissFirst: true, edit: "before second", priority: "important" },
    { dismissFirst: true, edit: "after both", priority: "" },
    { dismissFirst: true, edit: "priority before second", priority: "" },
    { dismissFirst: true, edit: "priority after both", priority: "" },
  ] as const)("restores shared scroll padding after concurrent receipts, first $dismissFirst, edit $edit and priority $priority", async ({ dismissFirst, edit, priority }) => {
    const pane = (first: AgentChangeReceipt | null, second: AgentChangeReceipt | null) => (
      <div data-testid="outer" style={{ height: 220, overflowY: "auto", scrollSnapType: "y mandatory" }}>
        {[first, second].map((change, index) => (
          <AgentChange key={index} change={change} onDismiss={() => {}}>
            <div style={{ height: 140, overflowY: "auto", scrollSnapAlign: "start" }}>
              <div style={{ height: 400 }} />
              <AgentChangeTarget name="agent-chat" before={false} after={true}>
                {(value) => <div style={{ height: 50 }}>{String(value)}</div>}
              </AgentChangeTarget>
            </div>
          </AgentChange>
        ))}
      </div>
    );
    const view = await render(pane(null, null));
    const outer = view.host.querySelector<HTMLElement>('[data-testid="outer"]')!;
    outer.style.setProperty("scroll-padding-block-start", "11px", priority);
    await view.rerender(pane(receipt, null));
    expect(outer.style.scrollPaddingBlockStart).not.toBe("11px");
    let finalPadding = edit === "none" ? "11px" : "73px";
    let finalPriority: string = priority;
    if (edit === "before second") outer.style.setProperty("scroll-padding-block-start", "73px", priority);
    if (edit === "priority before second") {
      finalPadding = outer.style.scrollPaddingBlockStart;
      finalPriority = "important";
      outer.style.setProperty("scroll-padding-block-start", finalPadding, finalPriority);
    }
    await view.rerender(pane(receipt, { ...receipt, id: "second" }));
    if (edit === "after both") outer.style.setProperty("scroll-padding-block-start", "73px", priority);
    if (edit === "priority after both") {
      finalPadding = outer.style.scrollPaddingBlockStart;
      finalPriority = "important";
      outer.style.setProperty("scroll-padding-block-start", finalPadding, finalPriority);
    }
    await view.rerender(dismissFirst ? pane(null, { ...receipt, id: "second" }) : pane(receipt, null));
    if (edit === "none") expect(outer.style.scrollPaddingBlockStart).not.toBe("11px");
    await view.rerender(pane(null, null));
    await expect.poll(() => outer.style.scrollPaddingBlockStart).toBe(finalPadding);
    expect(outer.style.getPropertyPriority("scroll-padding-block-start")).toBe(finalPriority);
  });

  it.each([
    { initial: "", priority: "", edit: "none" },
    { initial: "11px", priority: "important", edit: "none" },
    { initial: "11px", priority: "", edit: "value" },
    { initial: "11px", priority: "", edit: "priority" },
  ])("restores a snapping pane's own padding with $priority priority and later edit $edit", async ({ initial, priority, edit }) => {
    const pane = (change: AgentChangeReceipt | null) => (
      <div data-testid="scroller" style={{ height: 220, overflowY: "auto", scrollSnapType: "y mandatory" }}>
        <AgentChange change={change} onDismiss={() => {}}>
          <div style={{ position: "relative", top: -32 }}>
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => <span>{String(value)}</span>}
            </AgentChangeTarget>
          </div>
          <div style={{ height: 300 }} />
        </AgentChange>
      </div>
    );
    const view = await render(pane(null));
    const scroller = view.host.querySelector<HTMLElement>('[data-testid="scroller"]')!;
    scroller.style.setProperty("scroll-padding-block-start", initial, priority);
    await view.rerender(pane(receipt));
    expect(scroller.style.scrollPaddingBlockStart).not.toBe(initial);
    const expected = edit === "value" ? "73px" : edit === "priority" ? scroller.style.scrollPaddingBlockStart : initial;
    if (edit !== "none") scroller.style.setProperty("scroll-padding-block-start", expected, "important");
    await view.rerender(pane(null));
    await expect.poll(() => scroller.style.scrollPaddingBlockStart).toBe(expected);
    expect(scroller.style.getPropertyPriority("scroll-padding-block-start")).toBe(edit === "none" ? priority : "important");
  });

  it("preserves a scrollport's padding when an inner overflow container cannot scroll", async () => {
    const pane = (change: AgentChangeReceipt | null) => (
      <div data-testid="outer" style={{ height: 220, overflowY: "auto" }}>
        <AgentChange change={change} onDismiss={() => {}}>
          <div style={{ height: 400 }} />
          <div data-testid="inner" style={{ overflowY: "hidden" }}>
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => <span data-testid="setting">{String(value)}</span>}
            </AgentChangeTarget>
          </div>
          <div style={{ height: 300 }} />
        </AgentChange>
      </div>
    );
    const view = await render(pane(null));
    const outer = view.host.querySelector<HTMLElement>('[data-testid="outer"]')!;
    const inner = view.host.querySelector<HTMLElement>('[data-testid="inner"]')!;
    const target = view.host.querySelector<HTMLElement>('[data-testid="setting"]')!.parentElement!.parentElement!;
    outer.style.scrollPaddingBlockStart = "11px";
    expect(inner.scrollHeight).toBe(inner.clientHeight);
    let paddingDuringScroll = "";
    let marginDuringScroll = "";
    vi.mocked(Element.prototype.scrollIntoView).mockImplementation(function (this: Element) {
      if (this === target) {
        paddingDuringScroll = outer.style.scrollPaddingBlockStart;
        marginDuringScroll = target.style.scrollMarginBlockStart;
      }
    });
    await view.rerender(pane(receipt));
    expect(paddingDuringScroll).toBe("11px");
    expect(marginDuringScroll).not.toBe("");
  });

  it("keeps a larger app scroll padding while locating a nested setting", async () => {
    const pane = (change: AgentChangeReceipt | null) => (
      <div data-testid="outer" style={{ height: 220, overflowY: "auto", scrollPaddingBlockStart: 100 }}>
        <AgentChange change={change} onDismiss={() => {}}>
          <div style={{ height: 400 }} />
          <div style={{ height: 140, overflowY: "auto" }}>
            <div style={{ height: 400 }} />
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => <span>{String(value)}</span>}
            </AgentChangeTarget>
          </div>
          <div style={{ height: 300 }} />
        </AgentChange>
      </div>
    );
    const view = await render(pane(null));
    const outer = view.host.querySelector<HTMLElement>('[data-testid="outer"]')!;
    let paddingDuringScroll = "";
    vi.mocked(Element.prototype.scrollIntoView).mockImplementation(() => {
      paddingDuringScroll = getComputedStyle(outer).scrollPaddingBlockStart;
    });
    await view.rerender(pane(receipt));
    expect(paddingDuringScroll).toBe("100px");
    expect(outer.style.scrollPaddingBlockStart).toBe("100px");
  });

  it("restores the setting's scroll margin after locating it", async () => {
    const pane = (change: AgentChangeReceipt | null) => (
      <AgentChange change={change} onDismiss={() => {}}>
        <AgentChangeTarget name="agent-chat" before={false} after={true}>
          {(value) => <span data-testid="setting">{String(value)}</span>}
        </AgentChangeTarget>
      </AgentChange>
    );
    const view = await render(pane(null));
    const target = view.host.querySelector<HTMLElement>('[data-testid="setting"]')!.parentElement!.parentElement!;
    target.style.scrollMarginBlockStart = "12px";
    target.style.scrollMarginBlockEnd = "20px";
    let marginDuringScroll = "";
    let endDuringScroll = "";
    vi.mocked(Element.prototype.scrollIntoView).mockImplementation(function (this: Element) {
      if (!(this instanceof HTMLElement)) throw new Error("the scroll target is not an HTML element");
      marginDuringScroll = this.style.scrollMarginBlockStart;
      endDuringScroll = this.style.scrollMarginBlockEnd;
    });
    await view.rerender(pane(receipt));
    expect(marginDuringScroll).not.toBe("12px");
    expect(endDuringScroll).not.toBe("20px");
    expect(target.style.scrollMarginBlockStart).toBe("12px");
    expect(target.style.scrollMarginBlockEnd).toBe("20px");
  });

  it("uses the page viewport rather than treating body as a nested scrollport", async () => {
    const originalStyle = document.body.getAttribute("style");
    try {
      document.body.style.height = "100px";
      document.body.style.overflowY = "auto";
      vi.spyOn(document.body, "clientHeight", "get").mockReturnValue(100);
      vi.spyOn(document.body, "scrollHeight", "get").mockReturnValue(400);
      const view = await render(
        <AgentChange change={receipt} onDismiss={() => {}}>
          <div style={{ height: 300 }} />
          <AgentChangeTarget name="agent-chat" before={false} after={true}>
            {(value) => <div style={{ height: 120 }}>{String(value)}</div>}
          </AgentChangeTarget>
        </AgentChange>,
      );
      const line = view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!.closest<HTMLElement>(".sticky")!;
      expect(document.body.scrollHeight).toBeGreaterThan(document.body.clientHeight);
      expect(line.style.position).toBe("");
    } finally {
      if (originalStyle === null) document.body.removeAttribute("style");
      else document.body.setAttribute("style", originalStyle);
    }
  });

  it.each(["auto", "scroll", "hidden"] as const)("finds a scrollport with overflow-y %s", async (overflowY) => {
    const view = await render(
      <div data-testid="scroller" style={{ height: 140, overflowY }}>
        <AgentChange change={receipt} onDismiss={() => {}}>
          <div style={{ height: 300 }} />
          <AgentChangeTarget name="agent-chat" before={false} after={true}>
            {(value) => <div style={{ height: 120 }}>{String(value)}</div>}
          </AgentChangeTarget>
        </AgentChange>
      </div>,
    );
    const scroller = view.host.querySelector<HTMLElement>('[data-testid="scroller"]')!;
    const line = view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!.closest<HTMLElement>(".sticky")!;
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    expect(line.style.position).toBe("static");
  });

  it.each(["visible", "auto"] as const)("skips an inner %s box that is not a scrollport", async (overflowY) => {
    const view = await render(
      <div data-testid="scroller" style={{ height: 140, overflowY: "auto" }}>
        <AgentChange change={receipt} onDismiss={() => {}}>
          <div style={{ height: 300 }} />
          <div data-testid="inner" style={{ height: overflowY === "visible" ? 40 : 120, overflowY }}>
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => <div style={{ height: 120 }}>{String(value)}</div>}
            </AgentChangeTarget>
          </div>
        </AgentChange>
      </div>,
    );
    const inner = view.host.querySelector<HTMLElement>('[data-testid="inner"]')!;
    const line = view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!.closest<HTMLElement>(".sticky")!;
    if (overflowY === "visible") expect(inner.scrollHeight).toBeGreaterThan(inner.clientHeight);
    else expect(inner.scrollHeight).toBe(inner.clientHeight);
    expect(line.style.position).toBe("static");
  });

  it("keeps the receipt sticky when it and the setting fit exactly in the scrollport", async () => {
    const view = await render(
      <div data-testid="scroller" style={{ height: 164, overflowY: "auto" }}>
        <AgentChange change={receipt} onDismiss={() => {}}>
          <div style={{ height: 300 }} />
          <AgentChangeTarget name="agent-chat" before={false} after={true}>
            {(value) => <div data-testid="setting" style={{ height: 120 }}>{String(value)}</div>}
          </AgentChangeTarget>
        </AgentChange>
      </div>,
    );
    const scroller = view.host.querySelector<HTMLElement>('[data-testid="scroller"]')!;
    const line = view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!.closest<HTMLElement>(".sticky")!;
    const setting = view.host.querySelector<HTMLElement>('[data-testid="setting"]')!;
    expect(line.offsetHeight + setting.offsetHeight).toBe(scroller.clientHeight);
    expect(line.style.position).toBe("");
  });

  it("makes the receipt sticky again when the next setting fits", async () => {
    const view = await render(
      <div style={{ height: 164, overflowY: "auto" }}>
        <AgentChange change={{ ...receipt, targets: ["tall", "short"] }} onDismiss={() => {}}>
          <div style={{ height: 300 }} />
          <AgentChangeTarget name="tall" before={false} after={true}>
            {(value) => <div style={{ height: 160 }}>{String(value)}</div>}
          </AgentChangeTarget>
          <AgentChangeTarget name="short" before={false} after={true}>
            {(value) => <div style={{ height: 40 }}>{String(value)}</div>}
          </AgentChangeTarget>
        </AgentChange>
      </div>,
    );
    const line = view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!.closest<HTMLElement>(".sticky")!;
    expect(line.style.position).toBe("static");
    await act(() => observers[0]!.reveal());
    await expect.poll(() => observers[1]!.target).toBeDefined();
    expect(line.style.position).toBe("");
  });

  it("shows a setting taller than its scrollport without waiting for it to fit", async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    vi.unstubAllGlobals();
    vi.mocked(Element.prototype.scrollIntoView).mockRestore();
    const view = await render(
      <div style={{ height: 140, overflowY: "auto" }}>
        <AgentChange change={receipt} onDismiss={() => {}}>
          <div style={{ height: 600 }} />
          <AgentChangeTarget name="agent-chat" before={false} after={true}>
            {(value) => <div data-testid="tall-setting" style={{ height: 300 }}>{String(value)}</div>}
          </AgentChangeTarget>
        </AgentChange>
      </div>,
    );
    await expect.poll(() => view.host.querySelector('[data-testid="tall-setting"]')!.textContent).toBe("true");
  });

  it("selects unequal values when a changed receipt omits target names", async () => {
    const view = await render(
      <AgentChange change={{ ...receipt, targets: undefined }} onDismiss={() => {}}>
        <AgentChangeTarget name="changed" before={false} after={true}>{(value) => <span data-testid="changed">{String(value)}</span>}</AgentChangeTarget>
        <AgentChangeTarget name="same" before={true} after={true}>{(value) => <span data-testid="same">{String(value)}</span>}</AgentChangeTarget>
      </AgentChange>,
    );
    expect(view.host.querySelector('[data-testid="changed"]')!.textContent).toBe("false");
    expect(view.host.querySelector('[data-testid="same"]')!.textContent).toBe("true");
    expect(view.host.querySelectorAll('[data-ouro-part="highlight"]')).toHaveLength(1);
    expect(observers).toHaveLength(1);
  });

  it("does not replay a later unrelated edit when a receipt omits target names", async () => {
    const dismissed = vi.fn();
    const pane = (other: boolean) => (
      <AgentChange change={{ ...receipt, targets: undefined }} onDismiss={dismissed}>
        <AgentChangeTarget name="changed" before={false} after={true}>{(value) => <span data-testid="changed">{String(value)}</span>}</AgentChangeTarget>
        <AgentChangeTarget name="other" before={false} after={other}>{(value) => <span data-testid="other">{String(value)}</span>}</AgentChangeTarget>
      </AgentChange>
    );
    const view = await render(pane(false));
    await view.rerender(pane(true));
    expect(view.host.querySelector('[data-testid="other"]')!.textContent).toBe("true");
    expect(view.host.querySelectorAll('[data-ouro-part="highlight"]')).toHaveLength(1);
    expect(observers).toHaveLength(1);
    expect(dismissed).not.toHaveBeenCalled();
  });

  it("dismisses a receipt without undoing even while its target is not yet visible", async () => {
    function Example() {
      const [change, setChange] = useState<AgentChangeReceipt | null>(receipt);
      return <Pane change={change} onDismiss={() => setChange(null)} />;
    }
    const view = await render(<Example />);
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    const target = observers[0]!.target!;
    expect(control.getAttribute("aria-checked")).toBe("false");
    expect(target.querySelectorAll(':scope > [aria-hidden="true"]')).toHaveLength(1);
    await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
    expect(control.getAttribute("aria-checked")).toBe("true");
    expect(view.host.textContent).not.toContain(receipt.summary);
    expect(view.host.querySelector('[data-ouro-part="highlight"]')).toBeNull();
    expect(target.querySelectorAll(':scope > [aria-hidden="true"]')).toHaveLength(0);
    expect(observers[0]!.disconnected).toBe(true);
    await expect.poll(() => document.activeElement).toBe(control);
  });

  it("ignores a queued visibility callback from a replaced receipt", async () => {
    const pane = (change: AgentChangeReceipt, before: boolean, after: boolean) => (
      <AgentChange change={change} onDismiss={() => {}}>
        <AgentChangeTarget name="agent-chat" before={before} after={after}>
          {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={() => {}} />}
        </AgentChangeTarget>
      </AgentChange>
    );
    const view = await render(pane(receipt, false, true));
    const old = observers[0]!;
    const next = { ...receipt, id: "change-2", summary: "Turned off agent chat" };
    await view.rerender(pane(next, true, false));
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    expect(control.getAttribute("aria-checked")).toBe("true");
    await act(() => observers[1]!.reveal());
    await expect.poll(() => control.getAttribute("aria-checked")).toBe("false");
    const reads = vi.spyOn(old.target!, "getBoundingClientRect");
    await act(async () => {
      old.reveal();
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    expect(reads).not.toHaveBeenCalled();
    expect(control.getAttribute("aria-checked")).toBe("false");
  });

  it("cancels the queued visibility frame when a receipt is dismissed", async () => {
    const view = await render(<Pane change={receipt} />);
    const requested = vi.spyOn(window, "requestAnimationFrame");
    const cancelled = vi.spyOn(window, "cancelAnimationFrame");
    await act(() => observers[0]!.reveal());
    const frame = requested.mock.results.at(-1)?.value;
    expect(frame).toBeTypeOf("number");
    await view.rerender(<Pane change={null} />);
    expect(cancelled).toHaveBeenCalledWith(frame);
  });

  it("cancels the pending highlight frame when a receipt is dismissed", async () => {
    const view = await render(<Pane change={receipt} />);
    const frames = new Map<number, FrameRequestCallback>();
    let nextId = 0;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      const id = ++nextId;
      frames.set(id, callback);
      return id;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => { frames.delete(id); });
    await act(() => observers[0]!.reveal());
    for (let i = 0; i < 3; i++) {
      const frame = frames.entries().next().value;
      if (frame === undefined) throw new Error("the next geometry frame was not scheduled");
      frames.delete(frame[0]);
      await act(() => frame[1](performance.now()));
    }
    expect(view.host.querySelector('[data-ouro-part="highlight"]')!.hasAttribute("data-highlighted")).toBe(true);
    expect(frames.size).toBe(1);
    await view.rerender(<Pane change={null} />);
    expect(frames.size).toBe(0);
  });

  it("recognizes a large target that fills the intersection of scaled clipping ancestors", () => {
    const outer = document.createElement("div");
    Object.assign(outer.style, {
      position: "fixed", left: "100px", top: "100px", width: "100px", height: "100px",
      overflow: "hidden", transform: "scale(2)", transformOrigin: "top left",
    });
    const inner = document.createElement("div");
    Object.assign(inner.style, {
      position: "absolute", left: "50px", top: "50px", width: "100px", height: "100px", overflow: "hidden",
    });
    const target = document.createElement("div");
    Object.assign(target.style, {
      position: "absolute", left: "-25px", top: "-25px", width: "100px", height: "100px",
    });
    inner.append(target);
    outer.append(inner);
    document.body.append(outer);
    hosts.push(outer);
    const entry = visibilityEntry(target, [outer, inner]);
    expect(entry.intersectionRect.width).toBe(100);
    expect(entry.intersectionRect.height).toBe(100);
    expect(fillsVisibleArea(target, entry)).toBe(true);
  });

  it("does not treat a non-intersecting target as visible", () => {
    const { targets } = scrollFixture("visible", 80, 80);
    const target = targets[0]!;
    const entry = visibilityEntry(target, []);
    expect(fillsVisibleArea(target, { ...entry, isIntersecting: false })).toBe(false);
    expect(fillsVisibleArea(target, entry, null)).toBe(true);
  });

  it("does not measure ancestors that cannot clip the setting", () => {
    const { targets } = scrollFixture("visible", 80, 80);
    const target = targets[0]!;
    const ancestor = target.parentElement!;
    const entry = visibilityEntry(target, []);
    const measure = vi.spyOn(ancestor, "getBoundingClientRect");
    expect(fillsVisibleArea(target, entry)).toBe(true);
    expect(measure).not.toHaveBeenCalled();
  });

  it("uses the observer's viewport rather than clipping again to the document element", () => {
    const root = document.documentElement;
    const originalStyle = root.getAttribute("style");
    const target = document.createElement("div");
    Object.assign(target.style, { position: "fixed", left: "100px", top: "100px", width: "100px", height: "40px" });
    document.body.append(target);
    hosts.push(target);
    try {
      root.style.overflow = "hidden";
      vi.spyOn(root, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 20, 20));
      vi.spyOn(root, "clientWidth", "get").mockReturnValue(20);
      vi.spyOn(root, "clientHeight", "get").mockReturnValue(20);
      vi.spyOn(root, "offsetWidth", "get").mockReturnValue(20);
      vi.spyOn(root, "offsetHeight", "get").mockReturnValue(20);
      expect(fillsVisibleArea(target, visibilityEntry(target, []))).toBe(true);
    } finally {
      if (originalStyle === null) root.removeAttribute("style");
      else root.setAttribute("style", originalStyle);
    }
  });

  it.each([
    { overflowX: "clip", overflowY: "visible", contain: "none", axis: "x" },
    { overflowX: "visible", overflowY: "clip", contain: "none", axis: "y" },
    { overflowX: "visible", overflowY: "visible", contain: "paint", axis: "both" },
  ])("recognizes a target filling the $axis clip from overflow or containment", ({ overflowX, overflowY, contain, axis }) => {
    const clip = document.createElement("div");
    Object.assign(clip.style, {
      position: "fixed", left: "100px", top: "100px", width: "100px", height: "100px", overflowX, overflowY, contain,
    });
    const target = document.createElement("div");
    Object.assign(target.style, {
      position: "absolute",
      left: axis === "y" ? "0" : "-25px",
      top: axis === "x" ? "0" : "-25px",
      width: axis === "y" ? "100px" : "150px",
      height: axis === "x" ? "100px" : "150px",
    });
    clip.append(target);
    document.body.append(clip);
    hosts.push(clip);
    expect(fillsVisibleArea(target, visibilityEntry(target, [clip]))).toBe(true);
  });

  it.each([
    { axis: "x", offset: -70 },
    { axis: "x", offset: -57.5 },
    { axis: "y", offset: -70 },
    { axis: "y", offset: -57.5 },
  ])("accounts for the scaled border when a target partly fills the $axis clip at $offset", ({ axis, offset }) => {
    const clip = document.createElement("div");
    Object.assign(clip.style, {
      position: "fixed", left: "100px", top: "100px", width: "100px", height: "100px",
      boxSizing: "content-box", border: "10px solid", overflow: "hidden", transform: "scale(2)", transformOrigin: "top left",
    });
    const target = document.createElement("div");
    Object.assign(target.style, {
      position: "absolute",
      left: `${axis === "x" ? offset : 0}px`,
      top: `${axis === "y" ? offset : 0}px`,
      width: `${axis === "x" ? 150 : 100}px`,
      height: `${axis === "y" ? 150 : 100}px`,
    });
    clip.append(target);
    document.body.append(clip);
    hosts.push(clip);
    const entry = visibilityEntry(target, []);
    expect(fillsVisibleArea(target, entry)).toBe(false);
  });

  it.each([
    { axis: "x", offset: -75 },
    { axis: "x", offset: 25 },
    { axis: "y", offset: -75 },
    { axis: "y", offset: 25 },
  ])("waits while a large target only partly fills a scaled $axis clip at $offset", ({ axis, offset }) => {
    const clip = document.createElement("div");
    Object.assign(clip.style, {
      position: "fixed", left: "100px", top: "100px", width: "100px", height: "100px",
      overflow: "hidden", transform: "scale(2)", transformOrigin: "top left",
    });
    const target = document.createElement("div");
    Object.assign(target.style, {
      position: "absolute",
      left: `${axis === "x" ? offset : 0}px`,
      top: `${axis === "y" ? offset : 0}px`,
      width: `${axis === "x" ? 150 : 100}px`,
      height: `${axis === "y" ? 150 : 100}px`,
    });
    clip.append(target);
    document.body.append(clip);
    hosts.push(clip);
    const entry = visibilityEntry(target, [clip]);
    expect(axis === "x" ? entry.intersectionRect.width : entry.intersectionRect.height).toBe(150);
    expect(fillsVisibleArea(target, entry)).toBe(false);
  });

  it.each([
    { start: 0, end: 0, visible: false },
    { start: 12, end: 0, visible: true },
    { start: 0, end: 12, visible: true },
    { start: 9, end: 0, visible: true },
  ])("honors start $start and end $end scroll margins on an oversized setting", ({ start, end, visible }) => {
    const clip = document.createElement("div");
    Object.assign(clip.style, {
      position: "fixed", left: "100px", top: "100px", width: "100px", height: "100px", overflow: "hidden",
    });
    const target = document.createElement("div");
    Object.assign(target.style, {
      position: "absolute", left: "0", top: "-60px", width: "100px", height: "150px",
      scrollMarginBlockStart: `${start}px`, scrollMarginBlockEnd: `${end}px`,
    });
    clip.append(target);
    document.body.append(clip);
    hosts.push(clip);
    expect(visibilityEntry(target, [clip]).intersectionRect.height).toBe(90);
    expect(fillsVisibleArea(target, visibilityEntry(target, [clip]))).toBe(visible);
  });

  it.each(["width", "height"])("uses the observer's intersection when a setting exactly fits the clip's %s", (axis) => {
    const clip = document.createElement("div");
    Object.assign(clip.style, {
      position: "fixed", left: "100px", top: "100px", width: "100px", height: "100px", overflow: "hidden",
    });
    const target = document.createElement("div");
    Object.assign(target.style, { width: "100px", height: "100px" });
    clip.append(target);
    document.body.append(clip);
    hosts.push(clip);
    const entry = visibilityEntry(target, [clip]);
    const { left, top } = entry.intersectionRect;
    const partial = { ...entry, intersectionRect: new DOMRectReadOnly(left, top, axis === "width" ? 95 : 100, axis === "height" ? 95 : 100) };
    expect(fillsVisibleArea(target, partial)).toBe(false);
    if (axis === "width") {
      const nearlyFull = { ...entry, intersectionRect: new DOMRectReadOnly(left, top, 99.25, 100) };
      expect(fillsVisibleArea(target, nearlyFull)).toBe(false);
    }
  });

  it.each(["width", "height"])("uses measured overlap when the setting exceeds the clip's %s", (axis) => {
    const clip = document.createElement("div");
    Object.assign(clip.style, {
      position: "fixed", left: "100px", top: "100px", width: "100px", height: "100px", overflow: "hidden",
    });
    const target = document.createElement("div");
    Object.assign(target.style, {
      position: "absolute",
      left: axis === "width" ? "-25px" : "0",
      top: axis === "height" ? "-25px" : "0",
      width: axis === "width" ? "150px" : "100px",
      height: axis === "height" ? "150px" : "100px",
    });
    clip.append(target);
    document.body.append(clip);
    hosts.push(clip);
    const entry = visibilityEntry(target, [clip]);
    const { left, top } = entry.intersectionRect;
    const partial = { ...entry, intersectionRect: new DOMRectReadOnly(left, top, axis === "width" ? 90 : 100, axis === "height" ? 90 : 100) };
    expect(fillsVisibleArea(target, partial)).toBe(true);
  });

  it.each(["width", "height"])("accepts half-pixel observer rounding for a setting that fits in %s", (axis) => {
    const target = document.createElement("div");
    Object.assign(target.style, { position: "fixed", left: "100px", top: "100px", width: "100px", height: "40px" });
    document.body.append(target);
    hosts.push(target);
    const entry = visibilityEntry(target, []);
    const { left, top } = entry.intersectionRect;
    const partial = { ...entry, intersectionRect: new DOMRectReadOnly(left, top, axis === "width" ? 99.5 : 100, axis === "height" ? 39.5 : 40) };
    expect(fillsVisibleArea(target, partial)).toBe(true);
  });

  it("accepts one pixel of rounding for a setting wider than its clipping ancestor", () => {
    const clip = document.createElement("div");
    Object.assign(clip.style, {
      position: "fixed", left: "100px", top: "100px", width: "100px", height: "40px", overflow: "hidden",
    });
    const target = document.createElement("div");
    Object.assign(target.style, { position: "absolute", left: "-50.75px", width: "150px", height: "40px" });
    clip.append(target);
    document.body.append(clip);
    hosts.push(clip);
    const entry = visibilityEntry(target, [clip]);
    expect(entry.intersectionRect.width).toBe(99.25);
    expect(fillsVisibleArea(target, entry)).toBe(true);
  });

  it("does not treat a horizontally clipped ancestor as a vertical clip", () => {
    const clip = document.createElement("div");
    Object.assign(clip.style, {
      position: "fixed", left: "100px", top: "100px", width: "100px", height: "60px",
      overflowX: "clip", overflowY: "visible",
    });
    const target = document.createElement("div");
    Object.assign(target.style, {
      position: "absolute", left: "0", top: "20px", width: "100px", height: "160px",
    });
    clip.append(target);
    document.body.append(clip);
    hosts.push(clip);
    expect(getComputedStyle(clip).overflowY).toBe("visible");
    expect(fillsVisibleArea(target, visibilityEntry(target, []))).toBe(true);
  });

  it("does not treat a vertically clipped ancestor as a horizontal clip", () => {
    const clip = document.createElement("div");
    Object.assign(clip.style, {
      position: "fixed", left: "100px", top: "100px", width: "60px", height: "100px",
      overflowX: "visible", overflowY: "clip",
    });
    const target = document.createElement("div");
    Object.assign(target.style, {
      position: "absolute", left: "20px", top: "0", width: "160px", height: "100px",
    });
    clip.append(target);
    document.body.append(clip);
    hosts.push(clip);
    expect(getComputedStyle(clip).overflowX).toBe("visible");
    expect(fillsVisibleArea(target, visibilityEntry(target, []))).toBe(true);
  });

  it.each([
    { left: 0, top: 60, width: 200, height: 42, visible: false },
    { left: 0, top: 60, width: 200, height: 40, visible: true },
    { left: 0, top: 60, width: 100, height: 42, visible: true },
    { left: 0, top: 60, width: 100.5, height: 42, visible: true },
    { left: 200, top: 60, width: 100, height: 42, visible: true },
    { left: 199.5, top: 60, width: 100, height: 42, visible: true },
    { left: 0, top: 140, width: 200, height: 40, visible: true },
    { left: 0, top: 139.5, width: 200, height: 40, visible: true },
    { left: 0, top: 60, width: 200, height: 40.25, visible: true },
    { left: 0, top: 60, width: 200, height: 40.5, visible: true },
    { left: 0, top: 60, width: 200, height: 40.75, visible: false },
  ])("requires the receipt at $left,$top ($width by $height) to leave the target visible: $visible", ({ left, top, width, height, visible }) => {
    const target = document.createElement("div");
    Object.assign(target.style, { position: "fixed", left: "100px", top: "100px", width: "100px", height: "40px" });
    const line = document.createElement("div");
    Object.assign(line.style, { position: "fixed", left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    document.body.append(target, line);
    hosts.push(target, line);
    expect(fillsVisibleArea(target, visibilityEntry(target, []), line)).toBe(visible);
  });

  it.each([
    { width: 0, height: 500 },
    { width: 500, height: 0 },
  ])("does not reveal a target through a zero-sized $width by $height root", ({ width, height }) => {
    const { targets } = scrollFixture("visible", 80, 80);
    const target = targets[0]!;
    expect(fillsVisibleArea(target, visibilityEntry(target, [], new DOMRectReadOnly(0, 0, width, height)))).toBe(false);
  });

  it("ignores other intersections and waits again if the setting leaves view while scrolling", async () => {
    const view = await render(<Pane change={receipt} />);
    const observer = observers[0]!;
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await act(async () => {
      observer.notify(true, document.createElement("div"));
      await frame();
      await frame();
      await frame();
    });
    expect(control.getAttribute("aria-checked")).toBe("false");
    expect(highlight.hasAttribute("data-highlighted")).toBe(false);
    await act(async () => {
      observer.reveal();
      observer.notify(false);
      await frame();
      await frame();
      await frame();
    });
    expect(control.getAttribute("aria-checked")).toBe("false");
    expect(highlight.hasAttribute("data-highlighted")).toBe(false);
    await act(() => observer.reveal());
    await expect.poll(() => control.getAttribute("aria-checked")).toBe("true");
  });

  it("cancels geometry reads when the target leaves view before the next frame", async () => {
    const view = await render(<Pane change={receipt} />);
    const observer = observers[0]!;
    const reads = vi.spyOn(observer.target!, "getBoundingClientRect");
    await act(async () => {
      observer.reveal();
      observer.notify(false);
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    });
    expect(reads).not.toHaveBeenCalled();
    expect(view.host.querySelector('[role="switch"]')!.getAttribute("aria-checked")).toBe("false");
  });

  it.each(["scroll", "resize"])("does not read a hidden setting's geometry on %s", async (event) => {
    await render(<Pane change={receipt} />);
    const observer = observers[0]!;
    const reads = vi.spyOn(observer.target!, "getBoundingClientRect");
    await act(() => observer.notify(false));
    await act(async () => {
      if (event === "scroll") document.dispatchEvent(new Event("scroll"));
      else window.dispatchEvent(new Event("resize"));
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    expect(reads).not.toHaveBeenCalled();
  });

  it.each(["resize", "nested scroll"])("waits until a sticky receipt no longer covers the setting after %s", async (event) => {
    const view = await render(<div data-testid="scroller"><Pane change={receipt} /></div>);
    const observer = observers[0]!;
    const target = observer.target!;
    const line = view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!.closest<HTMLElement>(".sticky")!;
    const receiptBounds = line.getBoundingClientRect();
    let top = receiptBounds.bottom - 2;
    vi.spyOn(target, "getBoundingClientRect").mockImplementation(() => new DOMRect(receiptBounds.left + 10, top, 100, 40));
    const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    await act(async () => {
      observer.reveal();
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
    });
    expect(highlight.hasAttribute("data-highlighted")).toBe(false);
    expect(view.host.querySelector('[role="switch"]')!.getAttribute("aria-checked")).toBe("false");
    top = receiptBounds.bottom + 2;
    await act(() => {
      if (event === "resize") window.dispatchEvent(new Event("resize"));
      else view.host.querySelector('[data-testid="scroller"]')!.dispatchEvent(new Event("scroll"));
    });
    await expect.poll(() => view.host.querySelector('[role="switch"]')!.getAttribute("aria-checked")).toBe("true");
  });

  it("uses the last visibility entry when one delivery contains both an entry and an exit", async () => {
    const view = await render(<Pane change={receipt} />);
    const observer = observers[0]!;
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    await act(async () => {
      observer.notifySequence([true, false]);
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    });
    expect(control.getAttribute("aria-checked")).toBe("false");
    await act(() => observer.notifySequence([false, true]));
    await expect.poll(() => control.getAttribute("aria-checked")).toBe("true");
  });

  it("does not read layout again for a duplicate visibility event after the change", async () => {
    const view = await render(<Pane change={receipt} />);
    const observer = observers[0]!;
    const target = observer.target!;
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    await act(() => observer.reveal());
    await expect.poll(() => control.getAttribute("aria-checked")).toBe("true");
    expect(observer.disconnected).toBe(true);
    const reads = vi.spyOn(target, "getBoundingClientRect");
    await act(async () => {
      observer.reveal();
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    expect(reads).not.toHaveBeenCalled();
  });

  it.each(["arrival", "dismissal"])("removes the scroll and resize listeners on %s", async (event) => {
    const addScroll = vi.spyOn(document, "addEventListener");
    const removeScroll = vi.spyOn(document, "removeEventListener");
    const addResize = vi.spyOn(window, "addEventListener");
    const removeResize = vi.spyOn(window, "removeEventListener");
    const view = await render(<Pane change={receipt} />);
    const resize = addResize.mock.calls.find(([type]) => type === "resize")?.[1];
    expect(resize).toBeDefined();
    expect(addScroll.mock.calls.some(([type, listener, options]) => type === "scroll" && listener === resize && options === true)).toBe(true);
    if (event === "arrival") {
      await act(() => observers[0]!.reveal());
      await expect.poll(() => observers[0]!.disconnected).toBe(true);
    } else {
      await view.rerender(<Pane change={null} />);
    }
    expect(removeScroll).toHaveBeenCalledWith("scroll", resize, true);
    expect(removeResize).toHaveBeenCalledWith("resize", resize);
  });

  it("schedules only one geometry frame for duplicate visibility events", async () => {
    await render(<Pane change={receipt} />);
    const frame = vi.spyOn(window, "requestAnimationFrame");
    await act(() => {
      observers[0]!.reveal();
      observers[0]!.reveal();
    });
    expect(frame).toHaveBeenCalledTimes(1);
  });

  it("schedules only one geometry frame when scroll and resize arrive together", async () => {
    await render(<Pane change={receipt} />);
    const frame = vi.spyOn(window, "requestAnimationFrame");
    await act(() => {
      observers[0]!.reveal();
      document.dispatchEvent(new Event("scroll"));
      window.dispatchEvent(new Event("resize"));
    });
    expect(frame).toHaveBeenCalledTimes(1);
  });

  it.each(["top", "left", "width", "height"] as const)("waits while a setting's %s is still moving", async (dimension) => {
    const view = await render(<Pane change={receipt} />);
    const target = observers[0]!.target!;
    const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    const line = view.host.querySelector<HTMLElement>('[data-ouro-part="dismiss"]')!.closest<HTMLElement>(".sticky")!.getBoundingClientRect();
    const geometry = { top: line.bottom + 20, left: line.left + 10, width: 100, height: 40 };
    vi.spyOn(target, "getBoundingClientRect").mockImplementation(() => new DOMRect(geometry.left, geometry.top, geometry.width, geometry.height));
    const callbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    const nextFrame = async () => {
      const callback = callbacks.shift();
      if (!callback) throw new Error("the next geometry frame was not scheduled");
      await act(() => callback(performance.now()));
    };
    await act(() => observers[0]!.reveal());
    await nextFrame();
    await nextFrame();
    geometry[dimension] += 5;
    await nextFrame();
    expect(highlight.hasAttribute("data-highlighted")).toBe(false);
    await nextFrame();
    expect(highlight.hasAttribute("data-highlighted")).toBe(false);
    await nextFrame();
    expect(highlight.hasAttribute("data-highlighted")).toBe(true);
  });

  it("starts the arrival after two consecutive stable geometry readings", async () => {
    const view = await render(<Pane change={receipt} />);
    const callbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callbacks.push(callback);
      return callbacks.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    const nextFrame = async () => {
      const callback = callbacks.shift();
      if (!callback) throw new Error("the next geometry frame was not scheduled");
      await act(() => callback(performance.now()));
    };
    await act(() => observers[0]!.reveal());
    await nextFrame();
    await nextFrame();
    expect(control.getAttribute("aria-checked")).toBe("false");
    expect(highlight.hasAttribute("data-highlighted")).toBe(false);
    await nextFrame();
    expect(highlight.hasAttribute("data-highlighted")).toBe(true);
    expect(control.getAttribute("aria-checked")).toBe("false");
  });

  it("waits for a setting that fits to be more than barely visible before replaying", async () => {
    const view = await render(<Pane change={receipt} />);
    const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    await act(async () => {
      observers[0]!.revealPartially();
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
    });
    expect(highlight.hasAttribute("data-highlighted")).toBe(false);
    expect(control.getAttribute("aria-checked")).toBe("false");
    await act(() => observers[0]!.reveal());
    await expect.poll(() => control.getAttribute("aria-checked")).toBe("true");
  });

  it("follows later person edits rather than restoring the old value while visibility is pending", async () => {
    const view = await render(<Pane change={receipt} after={true} />);
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    expect(control.getAttribute("aria-checked")).toBe("false");
    await view.rerender(<Pane change={receipt} after={false} />);
    await view.rerender(<Pane change={receipt} after={true} />);
    expect(control.getAttribute("aria-checked")).toBe("true");
  });

  it("uses the current setting when a person presses it before the replay", async () => {
    const dismiss = vi.fn();
    function Setting() {
      const [enabled, setEnabled] = useState(true);
      return (
        <AgentChange change={receipt} onDismiss={dismiss}>
          <AgentChangeTarget name="agent-chat" before={false} after={enabled}>
            {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={setEnabled} />}
          </AgentChangeTarget>
          <output>{String(enabled)}</output>
        </AgentChange>
      );
    }
    const view = await render(<Setting />);
    const control = page.getByRole("switch", { name: "Agent chat" });
    expect(control.element().getAttribute("aria-checked")).toBe("false");
    await userEvent.click(control);
    expect(view.host.querySelector("output")!.textContent).toBe("false");
    expect(dismiss).toHaveBeenCalledOnce();
  });

  it("uses the current setting when a pending replay receives focus", async () => {
    const view = await render(<Pane change={receipt} />);
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    expect(control.getAttribute("aria-checked")).toBe("false");
    await act(() => control.focus());
    expect(document.activeElement).toBe(control);
    expect(control.getAttribute("aria-checked")).toBe("true");
  });

  it.each([
    { change: null, dismiss: false, state: "without a receipt" },
    { change: receipt, dismiss: false, state: "after the setting has focus" },
    { change: receipt, dismiss: true, state: "after the receipt is dismissed" },
  ])("keeps the app's pointer event batched $state", async ({ change, dismiss }) => {
    const seen: string[] = [];
    function Setting({ current }: { current: AgentChangeReceipt | null }) {
      const [count, setCount] = useState(0);
      return (
        <section onPointerDownCapture={() => setCount((value) => value + 1)}>
          <AgentChange change={current} onDismiss={() => {}}>
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => (
                <button type="button" onPointerDown={(event) => {
                  seen.push(event.currentTarget.closest("section")!.querySelector("output")!.textContent!);
                }}>
                  {String(value)}
                </button>
              )}
            </AgentChangeTarget>
          </AgentChange>
          <output>{count}</output>
        </section>
      );
    }
    const view = await render(<Setting current={change} />);
    const control = view.host.querySelector<HTMLButtonElement>("button:not([data-ouro-control])")!;
    await act(() => control.focus());
    if (dismiss) await view.rerender(<Setting current={null} />);
    await act(() => control.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    expect(seen).toEqual(["0"]);
    expect(view.host.querySelector("output")!.textContent).toBe("1");
  });

  it("uses the current setting for click-only activation before replay", async () => {
    function Setting() {
      const [enabled, setEnabled] = useState(true);
      return (
        <AgentChange change={receipt} onDismiss={() => {}}>
          <AgentChangeTarget name="agent-chat" before={false} after={enabled}>
            {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={setEnabled} />}
          </AgentChangeTarget>
          <output>{String(enabled)}</output>
        </AgentChange>
      );
    }
    const view = await render(<Setting />);
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    expect(control.getAttribute("aria-checked")).toBe("false");
    await act(() => control.click());
    expect(view.host.querySelector("output")!.textContent).toBe("false");
  });

  it.each(["button", "checkbox"])("uses the current value for a custom button with a %s type property", async (type) => {
    function Setting() {
      const [enabled, setEnabled] = useState(true);
      return (
        <AgentChange change={receipt} onDismiss={() => {}}>
          <AgentChangeTarget name="agent-chat" before={false} after={enabled}>
            {(value) => <button type="button" onClick={() => setEnabled(!value)}>{String(value)}</button>}
          </AgentChangeTarget>
          <output>{String(enabled)}</output>
        </AgentChange>
      );
    }
    const view = await render(<Setting />);
    const control = view.host.querySelector<HTMLButtonElement>("button:not([data-ouro-control])")!;
    Object.defineProperty(control, "type", { value: type, configurable: true });
    expect(control.textContent).toBe("false");
    await act(() => control.click());
    expect(view.host.querySelector("output")!.textContent).toBe("false");
  });

  it("leaves a text input's native checked state alone during click-only engagement", async () => {
    const checked: boolean[] = [];
    const view = await render(
      <AgentChange change={receipt} onDismiss={() => {}}>
        <AgentChangeTarget name="agent-chat" before="old" after="new">
          {(value) => <input type="text" value={value} onChange={() => {}} onClick={(event) => checked.push(event.currentTarget.checked)} />}
        </AgentChangeTarget>
      </AgentChange>,
    );
    const control = view.host.querySelector<HTMLInputElement>('input[type="text"]')!;
    await act(() => control.click());
    expect(checked).toEqual([false]);
    expect(control.checked).toBe(false);
    expect(control.value).toBe("new");
  });

  it.each([
    { change: null, dismiss: false, state: "without a receipt" },
    { change: receipt, dismiss: false, state: "after the setting has focus" },
    { change: receipt, dismiss: true, state: "after the receipt is dismissed" },
  ])("keeps a native control's click event batched $state", async ({ change, dismiss }) => {
    const seen: string[] = [];
    function Setting({ current }: { current: AgentChangeReceipt | null }) {
      const [count, setCount] = useState(0);
      return (
        <section onClickCapture={() => setCount((value) => value + 1)}>
          <AgentChange change={current} onDismiss={() => {}}>
            <AgentChangeTarget name="agent-chat" before={false} after={true}>
              {(value) => (
                <input type="checkbox" checked={value} onChange={() => {}} onClick={(event) => {
                  seen.push(event.currentTarget.closest("section")!.querySelector("output")!.textContent!);
                }} />
              )}
            </AgentChangeTarget>
          </AgentChange>
          <output>{count}</output>
        </section>
      );
    }
    const view = await render(<Setting current={change} />);
    const control = view.host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(() => control.focus());
    if (dismiss) await view.rerender(<Setting current={null} />);
    await act(() => control.click());
    expect(seen).toEqual(["0"]);
    expect(view.host.querySelector("output")!.textContent).toBe("1");
  });

  it.each([
    { clicked: "first", handler: "onChange" },
    { clicked: "second", handler: "onChange" },
    { clicked: "first", handler: "onClick" },
    { clicked: "second", handler: "onClick" },
  ])("selects the $clicked native radio through $handler for click-only activation before replay", async ({ clicked, handler }) => {
    const observed: boolean[] = [];
    function Setting() {
      const [choice, setChoice] = useState("second");
      return (
        <AgentChange change={receipt} onDismiss={() => {}}>
          <AgentChangeTarget name="agent-chat" before="first" after={choice}>
            {(value) => (
              <>
                <input type="radio" name="choice" aria-label="First" checked={value === "first"} onChange={() => { if (handler === "onChange") setChoice("first"); }} onClick={(event) => { observed.push(event.currentTarget.checked); if (handler === "onClick" && event.currentTarget.checked) setChoice("first"); }} />
                <input type="radio" name="choice" aria-label="Second" checked={value === "second"} onChange={() => { if (handler === "onChange") setChoice("second"); }} onClick={(event) => { observed.push(event.currentTarget.checked); if (handler === "onClick" && event.currentTarget.checked) setChoice("second"); }} />
              </>
            )}
          </AgentChangeTarget>
          <output>{choice}</output>
        </AgentChange>
      );
    }
    const view = await render(<Setting />);
    const control = view.host.querySelector<HTMLInputElement>(`input[aria-label="${clicked === "first" ? "First" : "Second"}"]`)!;
    await act(() => control.click());
    expect(observed).toEqual([true]);
    expect(view.host.querySelector("output")!.textContent).toBe(clicked);
    expect(control.checked).toBe(true);
  });

  it.each([
    { before: false, after: true, expected: false },
    { before: true, after: false, expected: true },
    { before: false, after: false, expected: true },
    { before: true, after: true, expected: false },
  ])("uses the current native checkbox value for click-only activation from $before to $after", async ({ before, after, expected }) => {
    function Setting() {
      const [enabled, setEnabled] = useState(after);
      return (
        <AgentChange change={receipt} onDismiss={() => {}}>
          <AgentChangeTarget name="agent-chat" before={before} after={enabled}>
            {(value) => <input type="checkbox" aria-label="Agent chat" checked={value} onChange={(event) => setEnabled(event.currentTarget.checked)} />}
          </AgentChangeTarget>
          <output>{String(enabled)}</output>
        </AgentChange>
      );
    }
    const view = await render(<Setting />);
    const control = view.host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(() => control.click());
    expect(view.host.querySelector("output")!.textContent).toBe(String(expected));
    expect(control.checked).toBe(expected);
  });

  it.each([false, true])("keeps a memoized checkbox bound to the current %s value working during replay", async (initial) => {
    const Control = memo(function Control({ checked, onCheckedChange }: { checked: boolean; onCheckedChange: (value: boolean) => void }) {
      return <input type="checkbox" checked={checked} onChange={(event) => onCheckedChange(event.currentTarget.checked)} />;
    });
    function Setting() {
      const [enabled, setEnabled] = useState(initial);
      return (
        <AgentChange change={receipt} onDismiss={() => {}}>
          <AgentChangeTarget name="agent-chat" before={!initial} after={enabled}>
            {() => <Control checked={enabled} onCheckedChange={setEnabled} />}
          </AgentChangeTarget>
          <output>{String(enabled)}</output>
        </AgentChange>
      );
    }
    const view = await render(<Setting />);
    const control = view.host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(control.checked).toBe(initial);
    await act(() => control.click());
    expect(control.checked).toBe(!initial);
    expect(view.host.querySelector("output")!.textContent).toBe(String(!initial));
  });

  it.each([
    { clicked: "first", changes: ["first"] },
    { clicked: "second", changes: [] },
  ])("keeps native change events for a memoized radio bound to the current value when $clicked is clicked", async ({ clicked, changes }) => {
    const observed: string[] = [];
    const Controls = memo(function Controls({ value, onValueChange }: { value: string; onValueChange: (value: string) => void }) {
      return (
        <>
          {["first", "second"].map((option) => (
            <input key={option} type="radio" name="choice" value={option} checked={value === option} onChange={(event) => {
              observed.push(event.currentTarget.value);
              onValueChange(event.currentTarget.value);
            }} />
          ))}
        </>
      );
    });
    function Setting() {
      const [choice, setChoice] = useState("second");
      return (
        <AgentChange change={receipt} onDismiss={() => {}}>
          <AgentChangeTarget name="agent-chat" before="first" after={choice}>
            {() => <Controls value={choice} onValueChange={setChoice} />}
          </AgentChangeTarget>
          <output>{choice}</output>
        </AgentChange>
      );
    }
    const view = await render(<Setting />);
    const control = view.host.querySelector<HTMLInputElement>(`input[value="${clicked}"]`)!;
    await act(() => control.click());
    expect(observed).toEqual(changes);
    expect(view.host.querySelector("output")!.textContent).toBe(clicked);
    expect(control.checked).toBe(true);
  });

  it.each(["onChange", "onClick"])("keeps a native checkbox's %s working when there is no receipt", async (handler) => {
    function Setting() {
      const [enabled, setEnabled] = useState(true);
      return (
        <AgentChange change={null} onDismiss={() => {}}>
          <AgentChangeTarget name="agent-chat" before={false} after={enabled}>
            {(value) => (
              <input
                type="checkbox"
                aria-label="Agent chat"
                checked={value}
                onChange={(event) => { if (handler === "onChange") setEnabled(event.currentTarget.checked); }}
                onClick={(event) => { if (handler === "onClick") setEnabled(event.currentTarget.checked); }}
              />
            )}
          </AgentChangeTarget>
          <output>{String(enabled)}</output>
        </AgentChange>
      );
    }
    const view = await render(<Setting />);
    const control = view.host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(() => control.click());
    expect(view.host.querySelector("output")!.textContent).toBe("false");
    expect(control.checked).toBe(false);
  });

  it.each([
    { before: false, after: true, expected: false },
    { before: true, after: false, expected: true },
  ])("uses the current value in a native checkbox's click closure from $before to $after", async ({ before, after, expected }) => {
    function Setting() {
      const [enabled, setEnabled] = useState(after);
      return (
        <AgentChange change={receipt} onDismiss={() => {}}>
          <AgentChangeTarget name="agent-chat" before={before} after={enabled}>
            {(value) => <input type="checkbox" aria-label="Agent chat" checked={value} onChange={() => {}} onClick={() => setEnabled(!value)} />}
          </AgentChangeTarget>
          <output>{String(enabled)}</output>
        </AgentChange>
      );
    }
    const view = await render(<Setting />);
    const control = view.host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(() => control.click());
    expect(view.host.querySelector("output")!.textContent).toBe(String(expected));
    expect(control.checked).toBe(expected);
  });

  it.each([
    { before: false, after: true, expected: false },
    { before: true, after: false, expected: true },
    { before: false, after: false, expected: true },
    { before: true, after: true, expected: false },
  ])("uses the current native checkbox value in an onClick handler from $before to $after", async ({ before, after, expected }) => {
    function Setting() {
      const [enabled, setEnabled] = useState(after);
      return (
        <AgentChange change={receipt} onDismiss={() => {}}>
          <AgentChangeTarget name="agent-chat" before={before} after={enabled}>
            {(value) => <input type="checkbox" aria-label="Agent chat" checked={value} onChange={() => {}} onClick={(event) => setEnabled(event.currentTarget.checked)} />}
          </AgentChangeTarget>
          <output>{String(enabled)}</output>
        </AgentChange>
      );
    }
    const view = await render(<Setting />);
    const control = view.host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(() => control.click());
    expect(view.host.querySelector("output")!.textContent).toBe(String(expected));
    expect(control.checked).toBe(expected);
  });

  it("preserves the current range when a person presses a pending slider", async () => {
    const updates: number[][] = [];
    function Setting() {
      const [range, setRange] = useState([30, 70]);
      return (
        <div style={{ width: 300 }}>
          <AgentChange change={{ ...receipt, targets: ["range"] }} onDismiss={() => {}}>
            <AgentChangeTarget name="range" before={[10, 90]} after={range}>
              {(value) => <Slider label="Range" value={value} onValueChange={(next) => { updates.push(next); setRange(next); }} />}
            </AgentChangeTarget>
          </AgentChange>
        </div>
      );
    }
    const view = await render(<Setting />);
    const control = view.host.querySelector<HTMLElement>("[data-ouro-slider-control]")!;
    const rect = control.getBoundingClientRect();
    const style = getComputedStyle(control);
    const start = (parseFloat(style.paddingInlineStart) || 0) + (parseFloat(style.borderInlineStartWidth) || 0);
    const end = (parseFloat(style.paddingInlineEnd) || 0) + (parseFloat(style.borderInlineEndWidth) || 0);
    await act(() => {
      control.dispatchEvent(new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        pointerType: "mouse",
        pointerId: 0,
        button: 0,
        buttons: 1,
        clientX: Math.round(rect.left + start + (rect.width - start - end) * 0.6),
        clientY: Math.round(rect.top + rect.height / 2),
      }));
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 0 }));
    });
    expect(updates[0]?.[0]).toBe(30);
    expect(updates[0]?.[1]).toBeGreaterThan(50);
    expect(updates[0]?.[1]).toBeLessThan(70);
  });

  it("uses the current setting without moving focus when it was already focused", async () => {
    const pane = (change: AgentChangeReceipt | null) => (
      <AgentChange change={change} onDismiss={() => {}}>
        <AgentChangeTarget name="agent-chat" before={false} after={true}>
          {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={() => {}} />}
        </AgentChangeTarget>
      </AgentChange>
    );
    const view = await render(pane(null));
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    control.focus();
    await view.rerender(pane(receipt));
    expect(document.activeElement).toBe(control);
    expect(control.getAttribute("aria-checked")).toBe("true");
  });

  it("keeps the current value when a focused replay is dismissed", async () => {
    const view = await render(<Pane change={receipt} />);
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    await act(() => observers[0]!.reveal());
    await expect.poll(() => control.getAttribute("aria-checked")).toBe("true");
    await act(() => control.focus());
    expect(document.activeElement).toBe(control);
    await view.rerender(<Pane change={null} />);
    expect(control.getAttribute("aria-checked")).toBe("true");
  });

  it("lets a form bind to the current value instead of replaying it", async () => {
    const view = await render(
      <form>
        <AgentChange change={{ ...receipt, targets: ["replay", "live"] }} onDismiss={() => {}}>
          <AgentChangeTarget name="replay" before={false} after={true}>
            {(value) => <Switch label="Replay" name="replay" checked={value} onCheckedChange={() => {}} />}
          </AgentChangeTarget>
          <AgentChangeTarget name="live" before={false} after={true}>
            {() => <Switch label="Live" name="live" checked={true} onCheckedChange={() => {}} />}
          </AgentChangeTarget>
        </AgentChange>
      </form>,
    );
    const form = view.host.querySelector("form")!;
    expect([...new FormData(form)]).toEqual([["live", "on"]]);
    await act(() => observers[0]!.reveal());
    await expect.poll(() => new FormData(form).get("replay")).toBe("on");
    expect(new FormData(form).get("live")).toBe("on");
  });

  it("keeps a receipt for equivalent array values and dismisses it for a real edit", async () => {
    const dismiss = vi.fn();
    const pane = (value: string[]) => (
      <AgentChange change={{ ...receipt, targets: ["choices"] }} onDismiss={dismiss}>
        <AgentChangeTarget name="choices" before={[]} after={value}>
          {(current) => <span>{current.join(", ")}</span>}
        </AgentChangeTarget>
      </AgentChange>
    );
    const view = await render(pane(["one"]));
    await view.rerender(pane(["one"]));
    expect(dismiss).not.toHaveBeenCalled();
    await view.rerender(pane(["two"]));
    expect(dismiss).toHaveBeenCalledOnce();
  });

  it("uses a target's comparison for equivalent structured values", async () => {
    const dismiss = vi.fn();
    const pane = (value: { label: string }) => (
      <AgentChange change={{ ...receipt, targets: ["choice"] }} onDismiss={dismiss}>
        <AgentChangeTarget name="choice" before={{ label: "before" }} after={value} isEqual={(left, right) => left.label === right.label}>
          {(current) => <span>{current.label}</span>}
        </AgentChangeTarget>
      </AgentChange>
    );
    const view = await render(pane({ label: "one" }));
    await view.rerender(pane({ label: "one" }));
    expect(dismiss).not.toHaveBeenCalled();
    await view.rerender(pane({ label: "two" }));
    expect(dismiss).toHaveBeenCalledOnce();
  });

  it("does not track later edits to a target removed from the same receipt", async () => {
    const renderSetting = vi.fn((value: boolean) => <span>{String(value)}</span>);
    const dismissed = vi.fn();
    const pane = (selected: boolean, after: boolean) => (
      <AgentChange change={{ ...receipt, targets: selected ? ["agent-chat"] : [] }} onDismiss={dismissed}>
        <AgentChangeTarget name="agent-chat" before={false} after={after}>{renderSetting}</AgentChangeTarget>
      </AgentChange>
    );
    const view = await render(pane(true, true));
    await view.rerender(pane(false, true));
    const renders = renderSetting.mock.calls.length;
    await view.rerender(pane(false, false));
    expect(renderSetting).toHaveBeenCalledTimes(renders + 1);
    expect(dismissed).not.toHaveBeenCalled();
  });

  it("replays and announces the same receipt again after it has been dismissed", async () => {
    const view = await render(<Pane change={null} />);
    const heard = watchAnnouncements();
    try {
      await view.rerender(<Pane change={receipt} />);
      await act(() => observers[0]!.reveal());
      const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
      await expect.poll(() => control.getAttribute("aria-checked")).toBe("true");
      await expect.poll(() => heard.count(receipt.summary)).toBe(1);
      await view.rerender(<Pane change={null} />);
      expect(control.getAttribute("aria-checked")).toBe("true");
      await view.rerender(<Pane change={receipt} />);
      expect(control.getAttribute("aria-checked")).toBe("false");
      await act(() => observers[1]!.reveal());
      await expect.poll(() => control.getAttribute("aria-checked")).toBe("true");
      await expect.poll(() => heard.count(receipt.summary)).toBe(2);
      expect(vi.mocked(Element.prototype.scrollIntoView)).toHaveBeenCalledTimes(2);
    } finally {
      heard.stop();
    }
  });

  it("replays consecutive identical summaries when their ids differ", async () => {
    const heard = watchAnnouncements();
    try {
      const view = await render(<Pane change={receipt} />);
      await act(() => observers[0]!.reveal());
      const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
      await expect.poll(() => control.getAttribute("aria-checked")).toBe("true");
      await expect.poll(() => heard.count(receipt.summary)).toBe(1);
      await view.rerender(<Pane change={{ ...receipt, id: "change-2" }} />);
      expect(control.getAttribute("aria-checked")).toBe("false");
      await act(() => observers[1]!.reveal());
      await expect.poll(() => control.getAttribute("aria-checked")).toBe("true");
      await expect.poll(() => heard.count(receipt.summary)).toBe(2);
    } finally {
      heard.stop();
    }
  });

  it("replays a receipt without an id when its changed target names differ", async () => {
    const change = { summary: "Changed a setting", by: "Your agent", targets: ["one"] };
    const pane = (current: AgentChangeReceipt) => (
      <AgentChange change={current} onDismiss={() => {}}>
        <AgentChangeTarget name="one" before={false} after={true}>{(value) => <span data-testid="one">{String(value)}</span>}</AgentChangeTarget>
        <AgentChangeTarget name="two" before={false} after={true}>{(value) => <span data-testid="two">{String(value)}</span>}</AgentChangeTarget>
      </AgentChange>
    );
    const view = await render(pane(change));
    await act(() => observers[0]!.reveal());
    await expect.poll(() => view.host.querySelector('[data-testid="one"]')!.textContent).toBe("true");
    await view.rerender(pane({ ...change, targets: ["two"] }));
    expect(view.host.querySelector('[data-testid="two"]')!.textContent).toBe("false");
    await act(() => observers[1]!.reveal());
    await expect.poll(() => view.host.querySelector('[data-testid="two"]')!.textContent).toBe("true");
  });

  it("replays and announces distinct changes without ids on the same setting", async () => {
    const pane = (change: AgentChangeReceipt, before: boolean, after: boolean) => (
      <AgentChange change={change} onDismiss={() => {}}>
        <AgentChangeTarget name="agent-chat" before={before} after={after}>
          {(value) => <span data-testid="setting">{String(value)}</span>}
        </AgentChangeTarget>
      </AgentChange>
    );
    const first = { summary: "Turned it on", by: "Your agent", targets: ["agent-chat"] };
    const second = { ...first, summary: "Turned it off" };
    const heard = watchAnnouncements();
    try {
      const view = await render(pane(first, false, true));
      await act(() => observers[0]!.reveal());
      await expect.poll(() => view.host.querySelector('[data-testid="setting"]')!.textContent).toBe("true");
      await expect.poll(() => heard.count(first.summary)).toBe(1);
      await view.rerender(pane(second, true, false));
      expect(view.host.querySelector('[data-testid="setting"]')!.textContent).toBe("true");
      await act(() => observers[1]!.reveal());
      await expect.poll(() => view.host.querySelector('[data-testid="setting"]')!.textContent).toBe("false");
      await expect.poll(() => heard.count(second.summary)).toBe(1);
    } finally {
      heard.stop();
    }
  });

  it("does not announce a revised line twice for the same change id", async () => {
    const heard = watchAnnouncements();
    try {
      const view = await render(<Pane change={receipt} />);
      await expect.poll(() => heard.count(receipt.summary)).toBe(1);
      await act(() => observers[0]!.reveal());
      await expect.poll(() => view.host.textContent).toContain(receipt.summary);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      await view.rerender(<Pane change={{ ...receipt, summary: "Agent chat is on" }} />);
      await act(async () => { await vi.advanceTimersByTimeAsync(AFTER_ACTION_MS); });
      expect(view.host.textContent).toContain("Agent chat is on");
      expect(heard.count("Agent chat is on")).toBe(0);
    } finally {
      vi.useRealTimers();
      heard.stop();
    }
  });

  it("offers Undo only when the app supplies it", async () => {
    const undo = vi.fn();
    const view = await render(<Pane change={receipt} />);
    expect(view.host.querySelector('[data-ouro-part="undo"]')).toBeNull();
    await view.rerender(<Pane change={receipt} onUndo={undo} />);
    await userEvent.click(page.getByRole("button", { name: "Undo" }));
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("keeps the setting's locator visible in forced colours", async () => {
    const view = await render(<Pane change={receipt} />);
    try {
      await commands.emulateMedia({ forcedColors: "active" });
      const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
      expect(getComputedStyle(highlight).outlineStyle).not.toBe("none");
      expect(parseFloat(getComputedStyle(highlight).outlineWidth)).toBeGreaterThanOrEqual(1);
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });

  it("keeps 4.5:1 contrast for a setting's description over the row highlight", async () => {
    const wasDark = document.documentElement.classList.contains("dark");
    try {
      for (const dark of [false, true]) {
        document.documentElement.classList.toggle("dark", dark);
        const view = await render(
          <div style={{ background: "var(--background)", width: 320 }}>
            <AgentChange change={receipt} onDismiss={() => {}}>
              <AgentChangeTarget name="agent-chat" before={false} after={true} className="p-3">
                {(value) => <Switch label="Agent chat" description="Talk with your agent about your tasks." checked={value} onCheckedChange={() => {}} />}
              </AgentChangeTarget>
            </AgentChange>
          </div>,
        );
        const description = view.host.querySelector<HTMLElement>('[data-slot="field-description"]')!;
        const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
        highlight.style.transition = "none";
        highlight.setAttribute("data-highlighted", "");
        const wash = highlight.getBoundingClientRect();
        const text = description.getBoundingClientRect();
        expect(wash.left).toBeLessThanOrEqual(text.left);
        expect(wash.right).toBeGreaterThanOrEqual(text.right);
        expect(getComputedStyle(highlight).pointerEvents).toBe("none");
        expect(await measureTextContrast(description, 4.5), dark ? "dark" : "light").toEqual({ pass: true });
        await view.rerender(null);
      }
    } finally {
      document.documentElement.classList.toggle("dark", wasDark);
    }
  });

  it("washes the full row without intercepting controls in right-to-left layouts", async () => {
    const view = await render(
      <div dir="rtl">
        <AgentChange change={receipt} onDismiss={() => {}}>
          <AgentChangeTarget name="agent-chat" before={false} after={true} className="p-3">
            {(value) => <Switch label="Agent chat" description="Talk with your agent about your tasks." checked={value} onCheckedChange={() => {}} />}
          </AgentChangeTarget>
        </AgentChange>
      </div>,
    );
    const description = view.host.querySelector<HTMLElement>('[data-slot="field-description"]')!;
    const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    const wash = highlight.getBoundingClientRect();
    const text = description.getBoundingClientRect();
    expect(wash.left).toBeLessThanOrEqual(text.left);
    expect(wash.right).toBeGreaterThanOrEqual(text.right);
    expect(getComputedStyle(highlight).pointerEvents).toBe("none");
  });

  it("clears a changed receipt when its target returns to the previous value", async () => {
    const dismissed = vi.fn();
    function Example({ enabled }: { enabled: boolean }) {
      const [change, setChange] = useState<AgentChangeReceipt | null>({ ...receipt, targets: undefined });
      return (
        <AgentChange change={change} onDismiss={() => { dismissed(); setChange(null); }}>
          <AgentChangeTarget name="agent-chat" before={false} after={enabled}>
            {(value) => <Switch label="Agent chat" checked={value} onCheckedChange={() => {}} />}
          </AgentChangeTarget>
        </AgentChange>
      );
    }
    const view = await render(<Example enabled />);
    await view.rerender(<Example enabled={false} />);
    await expect.poll(() => dismissed).toHaveBeenCalledTimes(1);
    expect(view.host.textContent).not.toContain(receipt.summary);
  });

  it("dismisses a receipt once when several changed settings become stale together", async () => {
    const dismissed = vi.fn();
    const pane = (after: boolean) => (
      <AgentChange change={{ ...receipt, targets: ["one", "two"] }} onDismiss={dismissed}>
        <AgentChangeTarget name="one" before={false} after={after}>{(value) => <span>{String(value)}</span>}</AgentChangeTarget>
        <AgentChangeTarget name="two" before={false} after={after}>{(value) => <span>{String(value)}</span>}</AgentChangeTarget>
      </AgentChange>
    );
    const view = await render(pane(true));
    await view.rerender(pane(false));
    expect(dismissed).toHaveBeenCalledTimes(1);
    await view.rerender(pane(false));
    expect(dismissed).toHaveBeenCalledTimes(1);
  });

  it("uses the current dismiss handler when a later receipt becomes stale", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const view = await render(<Pane change={receipt} onDismiss={first} />);
    const replacement = { ...receipt, id: "change-2", summary: "Changed again" };
    await view.rerender(<Pane change={replacement} onDismiss={second} />);
    await view.rerender(<Pane change={replacement} after={false} onDismiss={second} />);
    await expect.poll(() => second).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledWith("changed");
    expect(first).not.toHaveBeenCalled();
  });

  it("does not dismiss a new receipt because the previous one became stale", async () => {
    const dismiss = vi.fn();
    const view = await render(<Pane change={receipt} onDismiss={dismiss} />);
    await view.rerender(<Pane change={receipt} after={false} onDismiss={dismiss} />);
    expect(dismiss).toHaveBeenCalledOnce();
    dismiss.mockClear();
    const next = { ...receipt, id: "change-2", summary: "Changed again" };
    await view.rerender(<Pane change={next} onDismiss={dismiss} />);
    expect(dismiss).not.toHaveBeenCalled();
  });

  it("shows after at once with reduced motion and fades the highlight without moving", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const view = await render(<Pane change={null} after={false} />);
    await view.rerender(<Pane change={receipt} />);
    const control = view.host.querySelector<HTMLElement>('[role="switch"]')!;
    expect(control.getAttribute("aria-checked")).toBe("true");
    const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
    expect(getComputedStyle(highlight).transitionProperty).toBe("background-color, opacity");
    await act(() => observers[0]!.reveal());
    await expect.poll(() => getComputedStyle(highlight).opacity).toBe("0");
    expect(getComputedStyle(highlight).transform).toBe("none");
  });

  it("follows the app's reduced-motion setting for the value and scroll", async () => {
    const view = await render(<OuroProvider motion="reduced"><Pane change={receipt} /></OuroProvider>);
    expect(view.host.querySelector('[role="switch"]')!.getAttribute("aria-checked")).toBe("true");
    expect(vi.mocked(Element.prototype.scrollIntoView)).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: "instant" }),
    );
  });

  it("stops a smooth scroll and keeps queued scrolls instant when motion is reduced", async () => {
    const pane = (motion: "full" | "reduced") => (
      <OuroProvider motion={motion}>
        <AgentChange change={{ ...receipt, targets: ["one", "two"] }} onDismiss={() => {}}>
          <AgentChangeTarget name="one" before={false} after={true}>{(value) => <span data-testid="one">{String(value)}</span>}</AgentChangeTarget>
          <AgentChangeTarget name="two" before={false} after={true}>{(value) => <span data-testid="two">{String(value)}</span>}</AgentChangeTarget>
        </AgentChange>
      </OuroProvider>
    );
    const view = await render(pane("full"));
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    expect(scroll).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "smooth" }));
    await view.rerender(pane("reduced"));
    expect(view.host.querySelector('[data-testid="one"]')!.textContent).toBe("true");
    expect(view.host.querySelector('[data-testid="two"]')!.textContent).toBe("true");
    expect(scroll).toHaveBeenCalledTimes(2);
    expect(scroll).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "instant" }));
    const active = observers.findLast((observer) => !observer.disconnected && observer.target?.contains(view.host.querySelector('[data-testid="one"]')));
    if (active === undefined) throw new Error("the first target is not being observed");
    expect(active.observations).toBe(1);
    await act(() => active.reveal());
    await expect.poll(() => scroll.mock.calls.length).toBe(3);
    expect(scroll).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "instant" }));
    await view.rerender(pane("full"));
    await view.rerender(pane("reduced"));
    expect(scroll).toHaveBeenCalledTimes(4);
    expect(scroll).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "instant" }));
    const lastTarget = scroll.mock.contexts[3];
    if (!(lastTarget instanceof Element)) throw new Error("the last scroll has no target element");
    expect(lastTarget.contains(view.host.querySelector('[data-testid="two"]'))).toBe(true);
  });

  it("fades in the row highlight with color only, with and without reduced motion", async () => {
    for (const reduced of [false, true]) {
      await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
      const view = await render(<Pane change={receipt} />);
      const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
      const style = getComputedStyle(highlight);
      void style.backgroundColor;
      const duration = parseDuration(getComputedStyle(document.documentElement).getPropertyValue("--ouro-duration-fast"));
      highlight.setAttribute("data-highlighted", "");
      await expectMotion(highlight, { stem: "agent-change", state: "data-highlighted", properties: { "background-color": duration }, reduced });
    }
  });

  it("fades the highlight with opacity only, with and without reduced motion", async () => {
    for (const reduced of [false, true]) {
      await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
      const view = await render(<Pane change={receipt} />);
      const highlight = view.host.querySelector<HTMLElement>('[data-ouro-part="highlight"]')!;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      expect(highlight.hasAttribute("data-ending-style")).toBe(false);
      const duration = parseDuration(getComputedStyle(document.documentElement).getPropertyValue(reduced ? "--ouro-duration-fast" : "--ouro-duration-slow"));
      highlight.setAttribute("data-ending-style", "");
      await expectMotion(highlight, { stem: "agent-change", state: "data-ending-style", properties: { opacity: duration }, reduced });
      expect(getComputedStyle(highlight).opacity).toBe("0");
      await view.rerender(null);
    }
  });

  it("requires a target to be inside its AgentChange", () => {
    expect(() => renderToString(
      <AgentChangeTarget name="agent-chat" before={false} after={true}>{(value) => String(value)}</AgentChangeTarget>,
    )).toThrow('[ouro-ui] AgentChangeTarget: must be inside <AgentChange>. Fix: <AgentChange change={change} onDismiss={dismiss}><AgentChangeTarget name="setting" before={before} after={after}>{render}</AgentChangeTarget></AgentChange>.');
  });

  it("names the fix when an active receipt is missing its dismiss handler", () => {
    // @ts-expect-error The handler is required even if there is no receipt.
    const noReceipt = <AgentChange change={null}>Settings</AgentChange>;
    // @ts-expect-error An active receipt needs its dismiss handler.
    const missingDismiss = <AgentChange change={receipt}>Settings</AgentChange>;
    expect(() => renderToString(noReceipt)).not.toThrow();
    expect(() => renderToString(missingDismiss)).toThrow('[ouro-ui] AgentChange: an active change needs onDismiss. Fix: <AgentChange change={change} onDismiss={() => setChange(null)}>.');
  });

  it("names the supported props for a receipt", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    // @ts-expect-error message is not a prop.
    await render(<AgentChange change={receipt} onDismiss={() => {}} message="Changed">Settings</AgentChange>);
    // @ts-expect-error onClose is not a prop.
    await render(<AgentChange change={receipt} onDismiss={() => {}} onClose={() => {}}>Settings</AgentChange>);
    expect(warn.mock.calls.map(([message]) => message)).toEqual(expect.arrayContaining([
      '[ouro-ui] AgentChange: message is not a prop. Fix: change={{ summary: "...", by: "..." }}.',
      "[ouro-ui] AgentChange: onClose is not a prop. Fix: onDismiss={() => setChange(null)}.",
    ]));
  });

  it("points appearance classes on the pane and target to their own styling props", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await render(
      <AgentChange change={receipt} onDismiss={() => {}} className="bg-red-500">
        <AgentChangeTarget name="agent-chat" before={false} after={true} className="shadow-lg">
          {(value) => <span>{String(value)}</span>}
        </AgentChangeTarget>
      </AgentChange>,
    );
    expect(warn.mock.calls.map(([message]) => message)).toEqual(expect.arrayContaining([
      '[ouro-ui] AgentChange: "bg-red-500" sets appearance, and className is for layout only. Fix: style the pane around <AgentChange>; className is for layout.',
      '[ouro-ui] AgentChangeTarget: "shadow-lg" sets appearance, and className is for layout only. Fix: style the setting through its own props; className is for layout.',
    ]));
  });
});
