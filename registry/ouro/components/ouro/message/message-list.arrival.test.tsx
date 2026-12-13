import { createRef, memo, Profiler } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, type MessageListActions } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { holdFrames } from "@/registry/ouro/lib/ouro/testing/frames";

const roots: Root[] = [];
const hosts: Element[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await commands.emulateMedia({ reducedMotion: "no-preference" });
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

function Chat({ ids }: { ids: string[] }) {
  return (
    <MessageList label="Conversation" style={{ height: 300 }}>
      {ids.map((id) => (
        <Message key={id} id={id} variant="chat" role={id.startsWith("u") ? "user" : "assistant"} name={id.startsWith("u") ? "Ana" : "Ouro"}>
          {`Message ${id}`}
        </Message>
      ))}
    </MessageList>
  );
}

async function start(ids: string[], { hidden = false } = {}) {
  const host = document.createElement("div");
  host.hidden = hidden;
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<Chat ids={ids} />));
  return (next: string[]) => act(async () => root.render(<Chat ids={next} />));
}

const frames = async (count: number) => {
  for (let frame = 0; frame < count; frame++) await new Promise((resolve) => requestAnimationFrame(resolve));
};
const bubble = (id: string) => document.getElementById(id)!.querySelector<HTMLElement>("[data-ouro-message-content]")!;

describe("MessageList arrival", () => {
  it("draws an arriving message at once while the reader types, with or without reduced motion", async () => {
    for (const reduced of [false, true]) {
      await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
      const ids = [`u1-${reduced}`, `a1-${reduced}`];
      const render = await start(ids);
      const composer = document.createElement("textarea");
      document.body.append(composer);
      hosts.push(composer);
      composer.focus();
      await userEvent.type(composer, "draft");
      const arrived = `a2-${reduced}`;
      const arrivals: string[] = [];
      const onAnimationStart = (event: Event) => {
        const name = (event as AnimationEvent).animationName;
        if (name.startsWith("ouro-message-")) arrivals.push(name);
      };
      document.addEventListener("animationstart", onAnimationStart, true);
      try {
        await render([...ids, arrived]);
        const article = document.getElementById(arrived)!;
        await frames(2);
        expect(document.activeElement).toBe(composer);
        expect(composer.value).toBe("draft");
        expect(bubble(arrived).textContent).toBe(`Message ${arrived}`);
        expect(article.hasAttribute("data-starting-style")).toBe(false);
        expect(article.getAnimations({ subtree: true })).toEqual([]);
        expect(arrivals).toEqual([]);
        await userEvent.type(composer, " more");
        expect(composer.value).toBe("draft more");
        expect(article.getAnimations({ subtree: true })).toEqual([]);
      } finally {
        document.removeEventListener("animationstart", onAnimationStart, true);
      }
    }
  });

  it("draws the messages already there, and one that fills an empty list, with no arrival", async () => {
    const render = await start(["u1", "a1"]);
    expect(document.querySelector("[data-starting-style]")).toBeNull();
    await render([]);
    await render(["a9"]);
    expect(document.querySelector("[data-starting-style]")).toBeNull();
  });

  it("marks no arrival for a message that comes in while the list is hidden, so it does not grow in when shown", async () => {
    const render = await start(["u1", "a1"], { hidden: true });
    await render(["u1", "a1", "u2"]);
    expect(document.getElementById("u2")).not.toBeNull();
    expect(document.querySelector("[data-starting-style]")).toBeNull();
  });

  it("defers aria-setsize rewrites on already-drawn rows during unfocused scrolled-up tail arrivals and flushes on focus, keyboard, prepend, jump, and bottom scroll", async () => {
    const MemoRow = memo(function MemoRow({ id, text }: { id: string; text: string }) {
      return (
        <div className="contents">
          <Message id={id} role="assistant" name="Ouro" style={{ minHeight: 88 }}>
            {text}
          </Message>
        </div>
      );
    });
    const actions = createRef<MessageListActions>();
    const view = (items: { id: string; text: string }[]) => (
      <MessageList label="Long channel" actionsRef={actions} springy={false} style={{ height: 400, width: 360 }}>
        {items.map((item) => (
          <MemoRow key={item.id} id={item.id} text={item.text} />
        ))}
      </MessageList>
    );
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    let items = Array.from({ length: 40 }, (_, index) => ({ id: `m-${index}`, text: `Message ${index}` }));
    await act(async () => root.render(view(items)));
    await frames(4);
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const live = host.querySelector<HTMLElement>("[data-ouro-message-list-live]")!;
    const articles = () => [...content.querySelectorAll<HTMLElement>("article")];
    // Scroll well above the bottom with focus outside the list.
    scroller.scrollTop = Math.round(scroller.scrollHeight * 0.35);
    scroller.dispatchEvent(new Event("scroll"));
    await frames(4);
    const existing = new Set<Element>(articles());
    expect(existing.size).toBeGreaterThanOrEqual(5);
    const topBefore = scroller.scrollTop;
    let existingMutations = 0;
    const observer = new MutationObserver((records) => {
      for (const record of records) if (record.attributeName === "aria-setsize" && existing.has(record.target as Element)) existingMutations++;
    });
    observer.observe(content, { subtree: true, attributes: true, attributeFilter: ["aria-setsize"] });
    try {
      for (let count = 0; count < 6; count++) {
        items = [...items, { id: `arrived-${count}`, text: `Incoming ${count}` }];
        await act(async () => root.render(view(items)));
        await frames(2);
      }
      await expect.poll(() => live.textContent).toContain("Incoming 5");
      expect(live.children.length).toBe(5);
      expect(existingMutations).toBe(0);
      expect(Math.abs(scroller.scrollTop - topBefore)).toBeLessThanOrEqual(1);
      expect(document.getElementById("arrived-5")).not.toBeNull();
      // Focusing into the list flushes aria-setsize synchronously to 46 on every rendered article.
      articles()[0]!.focus();
      expect(articles().every((article) => article.getAttribute("aria-setsize") === "46")).toBe(true);
      // While focus stays inside the list, a new tail arrival updates aria-setsize immediately.
      items = [...items, { id: "arrived-focused", text: "Focused arrival" }];
      await act(async () => root.render(view(items)));
      expect(articles().every((article) => article.getAttribute("aria-setsize") === "47")).toBe(true);
      // Blurring out and receiving a tail arrival defers again; a keyboard event inside the scroller flushes synchronously.
      (document.activeElement as HTMLElement).blur();
      existingMutations = 0;
      const beforeKey = new Set<Element>(articles());
      items = [...items, { id: "arrived-key", text: "Key flush arrival" }];
      await act(async () => root.render(view(items)));
      expect([...beforeKey].every((node) => node.getAttribute("aria-setsize") === "47")).toBe(true);
      articles()[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true }));
      expect(articles().every((article) => article.getAttribute("aria-setsize") === "48")).toBe(true);
      // Prepending an older message shifts positions and updates aria-setsize immediately even unfocused.
      items = [...items, { id: "arrived-prepend", text: "Before prepend" }];
      await act(async () => root.render(view(items)));
      items = [{ id: "older-1", text: "Older history" }, ...items];
      await act(async () => root.render(view(items)));
      expect(articles().every((article) => article.getAttribute("aria-setsize") === "50")).toBe(true);
      // Jumping to newest flushes stale aria-setsize synchronously (before any async scroll event or render),
      // and a second call when clean skips re-walking content.
      items = [...items, { id: "arrived-jump", text: "Before jump" }];
      await act(async () => root.render(view(items)));
      expect(articles()[0]!.getAttribute("aria-setsize")).toBe("50");
      actions.current!.jumpToNewest();
      expect(articles().every((article) => article.getAttribute("aria-setsize") === "51")).toBe(true);
      await act(async () => {});
      const walkSpy = vi.spyOn(content, "querySelectorAll");
      actions.current!.jumpToNewest();
      expect(walkSpy).not.toHaveBeenCalled();
      walkSpy.mockRestore();
      // Scrolling back to the bottom via scroll event flushes stale aria-setsize synchronously.
      scroller.scrollTop = Math.round(scroller.scrollHeight * 0.35);
      scroller.dispatchEvent(new Event("scroll"));
      await frames(4);
      items = [...items, { id: "arrived-bottom", text: "Before bottom scroll" }];
      await act(async () => root.render(view(items)));
      expect(articles()[0]!.getAttribute("aria-setsize")).toBe("51");
      scroller.scrollTop = scroller.scrollHeight;
      scroller.dispatchEvent(new Event("scroll"));
      expect(articles().every((article) => article.getAttribute("aria-setsize") === "52")).toBe(true);
    } finally {
      observer.disconnect();
    }
  });

  it("defers growing endMark writes past keepAnchor and windowSync reads, skips redundant commit moves hold, and shrinks endMark before reading", async () => {
    const actions = createRef<MessageListActions>();
    const view = (items: { id: string; text: string }[]) => (
      <MessageList label="Channel" actionsRef={actions} springy={false} style={{ height: 400, width: 360 }}>
        {items.map((item) => (
          <Message key={item.id} id={item.id} role="assistant" name="Ouro" style={{ minHeight: 88 }}>
            {item.text}
          </Message>
        ))}
      </MessageList>
    );
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    let items = Array.from({ length: 40 }, (_, index) => ({ id: `g-${index}`, text: `Row ${index}` }));
    await act(async () => root.render(view(items)));
    await frames(4);
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    const endMark = scroller.querySelector<HTMLElement>("[data-ouro-message-list-end-mark]")!;
    scroller.scrollTop = Math.round(scroller.scrollHeight * 0.35);
    scroller.dispatchEvent(new Event("scroll"));
    await frames(4);
    // Track exact ordering between endMark.style.top writes and scroller.getBoundingClientRect reads.
    const events: string[] = [];
    const origRect = scroller.getBoundingClientRect.bind(scroller);
    const rectSpy = vi.spyOn(scroller, "getBoundingClientRect").mockImplementation(() => {
      events.push("read");
      return origRect();
    });
    const topBefore = parseFloat(endMark.style.top);
    Object.defineProperty(endMark.style, "top", {
      configurable: true,
      get: () => endMark.style.getPropertyValue("top"),
      set: (value: string) => {
        events.push(`write:${value}`);
        endMark.style.setProperty("top", value);
      },
    });
    try {
      // 1) Growing tail arrival: endMark write happens AFTER every read in keepAnchor and windowSync,
      // and the commit MutationObserver microtask skips calling hold() a second time.
      events.length = 0;
      items = [...items, { id: "g-40", text: "Row 40" }];
      flushSync(() => root.render(view(items)));
      const commitReads = events.filter((event) => event === "read").length;
      const firstWrite = events.findIndex((event) => event.startsWith("write:"));
      expect(firstWrite).toBeGreaterThan(0);
      expect(events.slice(firstWrite + 1)).not.toContain("read");
      expect(parseFloat(endMark.style.top)).toBeGreaterThan(topBefore);
      // Drain microtasks (MutationObserver): heldCommit suppresses a redundant moves -> hold() pass.
      await Promise.resolve();
      await Promise.resolve();
      expect(events.filter((event) => event === "read").length).toBe(commitReads);
      // 2) Shrinking list: endMark pulls up BEFORE scroller.getBoundingClientRect / farthest() reads.
      events.length = 0;
      items = items.slice(0, 30);
      flushSync(() => root.render(view(items)));
      const shrinkWrite = events.findIndex((event) => event.startsWith("write:"));
      const shrinkRead = events.indexOf("read");
      expect(shrinkWrite).toBeGreaterThanOrEqual(0);
      expect(shrinkWrite).toBeLessThan(shrinkRead);
      // 3) Direct holdPlace() (non-deferred keepAnchor) still updates endMark after its geometry reads.
      const beforeHold = parseFloat(endMark.style.top);
      const grown = scroller.querySelector<HTMLElement>("article")!;
      grown.style.minHeight = "220px";
      events.length = 0;
      actions.current!.holdPlace();
      const holdWrite = events.findIndex((event) => event.startsWith("write:"));
      expect(holdWrite).toBeGreaterThan(0);
      expect(events.slice(holdWrite + 1)).not.toContain("read");
      expect(parseFloat(endMark.style.top)).toBeGreaterThan(beforeHold);
      // 4) With browser scroll anchoring turned on (overflow-anchor: auto), growing content never shows endMark.
      scroller.style.overflowAnchor = "auto";
      endMark.style.display = "";
      grown.style.minHeight = "340px";
      actions.current!.holdPlace();
      expect(endMark.style.display).toBe("");
    } finally {
      rectSpy.mockRestore();
      delete (endMark.style as { top?: string }).top;
    }
  });

  it("defers live-region innerText reads past paint, avoids extra heard commits on single or unwindowed arrivals, coalesces speech, and cancels on hidden or unmount", async () => {
    let commits = 0;
    const labelSpy = vi.fn((author: string, text: string) => `${author}: ${text}`);
    const view = (items: { id: string; text: string; author?: string; role?: "user" | "assistant" }[]) => (
      <Profiler id="arrival-perf" onRender={() => void commits++}>
        <MessageList label="Channel" newMessageLabel={labelSpy} springy={false} style={{ height: 400, width: 360 }}>
          {items.map((item) => (
            <Message key={item.id} id={item.id} role={item.role ?? "assistant"} name={item.author ?? "Ouro"} style={{ minHeight: 88 }}>
              {item.text}
            </Message>
          ))}
        </MessageList>
      </Profiler>
    );
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    let items: { id: string; text: string; author?: string; role?: "user" | "assistant" }[] = Array.from({ length: 40 }, (_, index) => ({ id: `s-${index}`, text: `Msg ${index}` }));
    await act(async () => root.render(view(items)));
    await frames(4);
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    const live = host.querySelector<HTMLElement>("[data-ouro-message-list-live]")!;
    const spoken: string[] = [];
    const liveObserver = new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) spoken.push(node.textContent ?? "");
    });
    liveObserver.observe(live, { childList: true });
    scroller.scrollTop = Math.round(scroller.scrollHeight * 0.35);
    scroller.dispatchEvent(new Event("scroll"));
    await frames(4);
    const innerTextSpy = vi.spyOn(HTMLElement.prototype, "innerText", "get");
    const flushTasks = async () => {
      await new Promise((resolve) => setTimeout(resolve));
      await new Promise((resolve) => setTimeout(resolve));
    };
    try {
      // 1) First scrolled-up arrival raises jumpRoom without reading innerText synchronously; a subsequent single
      // arrival (with jumpRoom already raised) commits once even after macrotasks (no extra setHeard re-render)
      // and coalesces into the pending speakFrame.
      const held = holdFrames();
      try {
        innerTextSpy.mockClear();
        labelSpy.mockClear();
        items = [...items, { id: "s-40", text: "First deferred" }];
        flushSync(() => root.render(view(items)));
        await flushTasks();
        expect(innerTextSpy).not.toHaveBeenCalled();
        expect(spoken).toEqual([]);
        // 2) Second arrival while speakFrame is pending: 1 commit and coalesces into the same scheduled frame.
        commits = 0;
        const rafSpy = vi.spyOn(window, "requestAnimationFrame");
        items = [...items, { id: "s-41", text: "Second deferred" }];
        flushSync(() => root.render(view(items)));
        await flushTasks();
        expect(commits).toBe(1);
        expect(rafSpy).not.toHaveBeenCalled();
        rafSpy.mockRestore();
        expect(innerTextSpy).not.toHaveBeenCalled();
        // Step rAF so speakFrame clears and speakTimer is queued; third arrival while speakTimer is pending coalesces too.
        held.step(16);
        const timerRafSpy = vi.spyOn(window, "requestAnimationFrame");
        items = [...items, { id: "s-42", text: "Third deferred" }];
        flushSync(() => root.render(view(items)));
        await Promise.resolve();
        expect(timerRafSpy).not.toHaveBeenCalled();
        timerRafSpy.mockRestore();
      } finally {
        held.release();
      }
      await expect.poll(() => spoken.length).toBe(3);
      expect(spoken).toEqual(["Ouro: First deferred", "Ouro: Second deferred", "Ouro: Third deferred"]);
      expect(innerTextSpy).toHaveBeenCalled();
      // 2b) Multi-message burst on a windowed scrolled-up list drops the intermediate row via setHeard and trims fallback author text.
      const heldBurst = holdFrames();
      try {
        spoken.length = 0;
        labelSpy.mockClear();
        items = [
          ...items,
          { id: "burst-a", text: "Burst first", author: "  Ouro  " },
          { id: "burst-b", text: "Burst second" },
        ];
        flushSync(() => root.render(view(items)));
        await flushTasks();
        expect(document.getElementById("burst-a")).toBeNull();
        expect(document.getElementById("burst-b")).not.toBeNull();
      } finally {
        heldBurst.release();
      }
      await expect.poll(() => spoken.length).toBe(2);
      expect(spoken).toEqual(["Ouro: Burst first", "Ouro: Burst second"]);
      // 3) Hiding the container before flushSpeech fires drops queued speech without reading innerText.
      const heldHidden = holdFrames();
      try {
        spoken.length = 0;
        innerTextSpy.mockClear();
        labelSpy.mockClear();
        items = [...items, { id: "s-43", text: "Hidden before flush" }];
        flushSync(() => root.render(view(items)));
        await Promise.resolve();
        host.hidden = true;
        heldHidden.step(16);
      } finally {
        heldHidden.release();
      }
      await flushTasks();
      expect(spoken).toEqual([]);
      expect(labelSpy).not.toHaveBeenCalled();
      expect(innerTextSpy).not.toHaveBeenCalled();
      host.hidden = false;
      // 4) Unmounting while speakFrame is pending cancels the frame without announcing or reading innerText.
      const heldUnmountFrame = holdFrames();
      try {
        innerTextSpy.mockClear();
        labelSpy.mockClear();
        const rafSpy = vi.spyOn(window, "requestAnimationFrame");
        items = [...items, { id: "s-44", text: "Cancel frame on unmount" }];
        flushSync(() => root.render(view(items)));
        await Promise.resolve();
        const speakFrameId = rafSpy.mock.results.at(-1)!.value as number;
        rafSpy.mockRestore();
        const cancelRafSpy = vi.spyOn(window, "cancelAnimationFrame");
        flushSync(() => root.unmount());
        expect(cancelRafSpy).toHaveBeenCalledWith(speakFrameId);
        cancelRafSpy.mockRestore();
        heldUnmountFrame.step(16);
      } finally {
        heldUnmountFrame.release();
      }
      await flushTasks();
      expect(labelSpy).not.toHaveBeenCalled();
      expect(innerTextSpy).not.toHaveBeenCalled();
      // 5) Unmounting while speakTimer is pending cancels the timer without announcing or reading innerText.
      const host2 = document.createElement("div");
      document.body.append(host2);
      hosts.push(host2);
      const root2 = createRoot(host2);
      roots.push(root2);
      const short = [
        { id: "u-0", text: "Short 0" },
        { id: "u-1", text: "Short 1" },
      ];
      await act(async () => root2.render(view(short)));
      await frames(2);
      // A user message queues no speech and schedules no requestAnimationFrame for flushSpeech.
      const userRafSpy = vi.spyOn(window, "requestAnimationFrame");
      const withUser = [...short, { id: "u-own", text: "Own message", role: "user" as const, author: "Ana" }];
      flushSync(() => root2.render(view(withUser)));
      await Promise.resolve();
      expect(userRafSpy).not.toHaveBeenCalled();
      userRafSpy.mockRestore();
      // Also verify an unwindowed 2-message burst triggers only 1 commit even after macrotasks (no wasted setHeard render).
      const heldUnmountTimer = holdFrames();
      try {
        commits = 0;
        innerTextSpy.mockClear();
        labelSpy.mockClear();
        flushSync(() =>
          root2.render(
            view([
              ...withUser,
              { id: "u-2", text: "Burst A" },
              { id: "u-3", text: "Burst B" },
            ]),
          ),
        );
        await flushTasks();
        expect(commits).toBe(1);
        const timerSpy = vi.spyOn(window, "setTimeout");
        heldUnmountTimer.step(16);
        const speakTimerId = timerSpy.mock.results.at(-1)!.value as ReturnType<typeof setTimeout>;
        timerSpy.mockRestore();
        const clearTimerSpy = vi.spyOn(window, "clearTimeout");
        flushSync(() => root2.unmount());
        expect(clearTimerSpy).toHaveBeenCalledWith(speakTimerId);
        clearTimerSpy.mockRestore();
      } finally {
        heldUnmountTimer.release();
      }
      await flushTasks();
      expect(labelSpy).not.toHaveBeenCalled();
      expect(innerTextSpy).not.toHaveBeenCalled();
    } finally {
      liveObserver.disconnect();
    }
  });

  it("avoids a post-mount setMounted commit and defers open endMark and keepWhole rounding writes past mount layout reads", async () => {
    const held = holdFrames();
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    let commits = 0;
    try {
      await act(async () =>
        root.render(
          <Profiler id="mount-perf" onRender={() => void commits++}>
            <MessageList label="Conversation" windowing={false} springy={false} style={{ height: 200, width: 360 }}>
              {Array.from({ length: 11 }, (_, i) => (
                <Message key={i} id={`mp-${i}`} variant={i % 2 ? "post" : "chat"} role={i % 2 ? "assistant" : "user"} name={i % 2 ? "Ouro" : "Ana"} style={{ height: i === 10 ? 40.5 : 40, boxSizing: "border-box" }}>
                  {`Row ${i}`}
                </Message>
              ))}
            </MessageList>
          </Profiler>,
        ),
      );
      // mountedRef avoids a redundant post-mount commit when useEffect runs after initial mount (before the painted frame).
      expect(commits).toBe(1);
      // Fractional content height was still rounded via keepWhole's deferred write, and endMark landed cleanly.
      const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
      const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
      const endMark = scroller.querySelector<HTMLElement>("[data-ouro-message-list-end-mark]")!;
      expect(endMark.style.display).toBe("block");
      expect(parseFloat(getComputedStyle(content).height) % 1).toBe(0);
      expect(scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight).toBeLessThanOrEqual(1);
    } finally {
      held.release();
    }
    // Windowed mount with fractional row heights defers endMark and keepWhole padding writes past windowSync's entry and slot reads.
    let sawWindowSync = false;
    let endDisplayAtWindowSync: string | null = null;
    let padTopAtWindowSync: string | null = null;
    const host2 = document.createElement("div");
    document.body.append(host2);
    hosts.push(host2);
    const root2 = createRoot(host2);
    roots.push(root2);
    const origClientRects = Element.prototype.getClientRects;
    const rectsSpy = vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
      if (!sawWindowSync && host2.contains(this) && this.hasAttribute("data-ouro-message-list-content")) {
        sawWindowSync = true;
        endDisplayAtWindowSync = host2.querySelector<HTMLElement>("[data-ouro-message-list-end-mark]")!.style.display;
        padTopAtWindowSync = (this as HTMLElement).style.paddingTop;
      }
      return origClientRects.call(this);
    });
    try {
      flushSync(() =>
        root2.render(
          <MessageList label="Windowed mount" springy={false} style={{ height: 300, width: 360 }}>
            {Array.from({ length: 30 }, (_, i) => (
              <Message key={i} id={`wm-${i}`} role="assistant" name="Ouro" style={{ height: i === 29 ? 40.5 : 40, boxSizing: "border-box" }}>
                {`Windowed ${i}`}
              </Message>
            ))}
          </MessageList>,
        ),
      );
      expect(sawWindowSync).toBe(true);
      expect(endDisplayAtWindowSync).toBe("");
      expect(padTopAtWindowSync).toBe("");
      const endMark2 = host2.querySelector<HTMLElement>("[data-ouro-message-list-end-mark]")!;
      const content2 = host2.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
      expect(endMark2.style.display).toBe("block");
      expect(parseFloat(getComputedStyle(content2).height) % 1).toBe(0);
      // Also verify initialAnchor mount defers open(true)'s endMark write cleanly.
      const host3 = document.createElement("div");
      document.body.append(host3);
      hosts.push(host3);
      const root3 = createRoot(host3);
      roots.push(root3);
      flushSync(() =>
        root3.render(
          <MessageList label="Anchored mount" initialAnchor="am-5" windowing={false} springy={false} style={{ height: 200, width: 360 }}>
            {Array.from({ length: 20 }, (_, i) => (
              <Message key={i} id={`am-${i}`} role="assistant" name="Ouro" style={{ height: 40, boxSizing: "border-box" }}>
                {`Anchored ${i}`}
              </Message>
            ))}
          </MessageList>,
        ),
      );
      const endMark3 = host3.querySelector<HTMLElement>("[data-ouro-message-list-end-mark]")!;
      expect(endMark3.style.display).toBe("block");
      // Mounting empty (no messages, only a tall non-message header) still defers its fallback keepAnchor(true) write past windowSync.
      const host4 = document.createElement("div");
      document.body.append(host4);
      hosts.push(host4);
      const root4 = createRoot(host4);
      roots.push(root4);
      let emptyEndDisplayDuringSync: string | null = null;
      const origStyle4 = window.getComputedStyle.bind(window);
      const emptySyncSpy = vi.spyOn(window, "getComputedStyle").mockImplementation((el, pseudo) => {
        const content4 = host4.querySelector<HTMLElement>("[data-ouro-message-list-content]");
        if (emptyEndDisplayDuringSync === null && content4 && el === content4) {
          emptyEndDisplayDuringSync = host4.querySelector<HTMLElement>("[data-ouro-message-list-end-mark]")!.style.display;
        }
        return origStyle4(el, pseudo);
      });
      try {
        flushSync(() =>
          root4.render(
            <MessageList label="Empty with header" windowing={false} springy={false} style={{ height: 200, width: 360 }}>
              <div style={{ height: 400 }} />
            </MessageList>,
          ),
        );
        expect(emptyEndDisplayDuringSync).toBe("");
        expect(host4.querySelector<HTMLElement>("[data-ouro-message-list-end-mark]")!.style.display).toBe("block");
      } finally {
        emptySyncSpy.mockRestore();
      }
    } finally {
      rectsSpy.mockRestore();
    }
  });
});
