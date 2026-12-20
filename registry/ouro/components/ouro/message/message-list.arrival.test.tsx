import { createRef, memo, Profiler, type ReactNode } from "react";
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
// Settled: no rows wait to draw (a band's widen or a slice that drips in), and the scroll, height and rows hold for two frames.
const settle = async (scroller: HTMLElement) => {
  let last = "";
  await expect
    .poll(async () => {
      await frames(2);
      const now = `${scroller.scrollTop}|${scroller.scrollHeight}|${scroller.querySelectorAll("[data-ouro-message-list-slot]").length}`;
      const same = now === last && !scroller.hasAttribute("data-ouro-message-list-drawing");
      last = now;
      return same;
    })
    .toBe(true);
};
const bubble = (id: string) => document.getElementById(id)!.querySelector<HTMLElement>("[data-ouro-message-content]")!;

describe("MessageList arrival", () => {
  it.each(["no-preference", "reduce"] as const)("draws an arriving message at once while the reader types, motion %s", async (reducedMotion) => {
    await commands.emulateMedia({ reducedMotion });
    const ids = ["u1", "a1"];
    const render = await start(ids);
    const composer = document.createElement("textarea");
    document.body.append(composer);
    hosts.push(composer);
    composer.focus();
    await userEvent.keyboard("draft");
    const arrivals: string[] = [];
    const onAnimationStart = (event: Event) => {
      const name = (event as AnimationEvent).animationName;
      if (name.startsWith("ouro-message-")) arrivals.push(name);
    };
    document.addEventListener("animationstart", onAnimationStart, true);
    try {
      await render([...ids, "a2"]);
      const article = document.getElementById("a2")!;
      await frames(2);
      expect(document.activeElement).toBe(composer);
      expect(composer.value).toBe("draft");
      expect(bubble("a2").textContent).toBe("Message a2");
      expect(article.hasAttribute("data-starting-style")).toBe(false);
      expect(article.getAnimations({ subtree: true })).toEqual([]);
      expect(arrivals).toEqual([]);
      await userEvent.keyboard(" more");
      expect(composer.value).toBe("draft more");
      expect(article.getAnimations({ subtree: true })).toEqual([]);
    } finally {
      document.removeEventListener("animationstart", onAnimationStart, true);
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
    const live = document.querySelector<HTMLElement>("[data-ouro-message-list-live]")!;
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
      // While focus stays inside the list, a new tail arrival updates the focused message's aria-setsize at once and
      // leaves the others, which each flush when focus reaches them.
      const focused = articles()[0]!;
      const others = new Set(articles().slice(1));
      observer.takeRecords();
      existingMutations = 0;
      items = [...items, { id: "arrived-focused", text: "Focused arrival" }];
      await act(async () => root.render(view(items)));
      expect(focused.getAttribute("aria-setsize")).toBe("47");
      expect([...others].every((article) => article.getAttribute("aria-setsize") === "46")).toBe(true);
      await Promise.resolve();
      expect(existingMutations).toBe(1);
      articles()[1]!.focus();
      expect(articles()[1]!.getAttribute("aria-setsize")).toBe("47");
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

  it("holds aria-setsize on direct Message children during scrolled-up tail arrivals, and updates immediately on prepend or removal", async () => {
    const view = (items: { id: string; text: string }[]) => (
      <MessageList label="Direct channel" springy={false} style={{ height: 400, width: 360 }}>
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
    let items = Array.from({ length: 40 }, (_, index) => ({ id: `d-${index}`, text: `Direct ${index}` }));
    await act(async () => root.render(view(items)));
    await frames(4);
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const articles = () => [...content.querySelectorAll<HTMLElement>("article")];
    scroller.scrollTop = Math.round(scroller.scrollHeight * 0.35);
    scroller.dispatchEvent(new Event("scroll"));
    await frames(4);
    const existing = new Set<Element>(articles());
    expect(existing.size).toBeGreaterThanOrEqual(5);
    let mutations = 0;
    const observer = new MutationObserver((records) => {
      for (const record of records) if (record.attributeName === "aria-setsize" && existing.has(record.target as Element)) mutations++;
    });
    observer.observe(content, { subtree: true, attributes: true, attributeFilter: ["aria-setsize"] });
    try {
      // Tail arrival while scrolled up keeps each already-drawn direct Message's aria-setsize untouched.
      items = [...items, { id: "d-tail", text: "Direct arrival" }];
      await act(async () => root.render(view(items)));
      await Promise.resolve();
      expect(mutations).toBe(0);
      expect([...existing].every((node) => node.getAttribute("aria-setsize") === "40")).toBe(true);
      // Prepending an older message shifts pos and immediately updates aria-setsize.
      items = [{ id: "d-older", text: "Direct older" }, ...items];
      await act(async () => root.render(view(items)));
      expect(articles().every((article) => article.getAttribute("aria-setsize") === "42")).toBe(true);
      // Removing a tail message shrinks size (< prior.size) and immediately updates aria-setsize.
      items = items.slice(0, -1);
      await act(async () => root.render(view(items)));
      expect(articles().every((article) => article.getAttribute("aria-setsize") === "41")).toBe(true);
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
    const view = (items: { id: string; text: string; author?: string; role?: "user" | "assistant"; pre?: boolean }[]) => (
      <Profiler id="arrival-perf" onRender={() => void commits++}>
        <MessageList label="Channel" newMessageLabel={labelSpy} springy={false} style={{ height: 400, width: 360 }}>
          {items.map((item) => (
            <Message key={item.id} id={item.id} role={item.role ?? "assistant"} name={item.author ?? "Ouro"} style={{ minHeight: 88 }}>
              {item.pre ? <span style={{ whiteSpace: "pre" }}>{item.text}</span> : item.text}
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
    let items: { id: string; text: string; author?: string; role?: "user" | "assistant"; pre?: boolean }[] = Array.from({ length: 40 }, (_, index) => ({ id: `s-${index}`, text: `Msg ${index}` }));
    await act(async () => root.render(view(items)));
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await settle(scroller);
    const live = document.querySelector<HTMLElement>("[data-ouro-message-list-live]")!;
    const spoken: string[] = [];
    const liveObserver = new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) spoken.push(node.textContent ?? "");
    });
    liveObserver.observe(live, { childList: true });
    scroller.scrollTop = Math.round(scroller.scrollHeight * 0.35);
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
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
        let rafCalls = 0;
        const heldRaf = window.requestAnimationFrame;
        window.requestAnimationFrame = (cb) => {
          rafCalls++;
          return heldRaf(cb);
        };
        try {
          items = [...items, { id: "s-41", text: "Second deferred" }];
          flushSync(() => root.render(view(items)));
          await flushTasks();
          expect(commits).toBe(1);
          expect(rafCalls).toBe(0);
          expect(innerTextSpy).not.toHaveBeenCalled();
          // Step rAF so speakFrame clears and speakTimer is queued; third arrival while speakTimer is pending coalesces too.
          held.step(16);
          rafCalls = 0;
          items = [...items, { id: "s-42", author: "Ana\nBot", text: "  Third\ndeferred  ", pre: true }];
          flushSync(() => root.render(view(items)));
          await Promise.resolve();
          expect(rafCalls).toBe(0);
        } finally {
          window.requestAnimationFrame = heldRaf;
        }
      } finally {
        held.release();
      }
      await expect.poll(() => spoken.length).toBe(3);
      expect(spoken).toEqual(["Ouro: First deferred", "Ouro: Second deferred", "Ana Bot: Third\ndeferred"]);
      // Only the formatted multi-line author and reply read innerText; plain replies and plain author names avoid it.
      expect(innerTextSpy).toHaveBeenCalledTimes(2);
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
      // 6) First scrolled-up arrival isolates JumpRoom and Announcements into leaf commits without re-rendering MessageList,
      // and making the list inert before flushSpeech cancels speech without reading innerText.
      let listCommits = 0;
      const trackList = (actions: MessageListActions | null) => {
        if (actions) listCommits++;
      };
      const host3 = document.createElement("div");
      document.body.append(host3);
      hosts.push(host3);
      const root3 = createRoot(host3);
      roots.push(root3);
      const makeRows = (count: number) => (
        <MessageList label="Isolated" actionsRef={trackList} springy={false} style={{ height: 300, width: 360 }}>
          {Array.from({ length: count }, (_, i) => (
            <Message key={`iso-${i}`} id={`iso-${i}`} role="assistant" name="Ouro" style={{ minHeight: 80 }}>
              {`Isolated ${i}`}
            </Message>
          ))}
        </MessageList>
      );
      await act(async () => root3.render(makeRows(25)));
      const scroller3 = host3.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
      await settle(scroller3);
      const live3 = [...document.querySelectorAll<HTMLElement>("[data-ouro-message-list-live]")].at(-1)!;
      scroller3.scrollTop = 0;
      scroller3.dispatchEvent(new Event("scroll"));
      await settle(scroller3);
      expect(host3.querySelector("[data-ouro-message-list-jump]")).not.toBeNull();
      expect(host3.querySelector("[data-ouro-message-list-jump-room]")).toBeNull();
      innerTextSpy.mockClear();
      const beforeArrival = listCommits;
      await act(async () => root3.render(makeRows(26)));
      await expect.poll(() => host3.querySelector("[data-ouro-message-list-jump-room]")).not.toBeNull();
      await expect.poll(() => live3.textContent ?? "").toContain("Isolated 25");
      // Only the parent's own render(makeRows(26)) committed MessageList; neither JumpRoom nor Announcements re-rendered it.
      expect(listCommits).toBe(beforeArrival + 1);
      expect(innerTextSpy).not.toHaveBeenCalled();
      // Making host3 inert before flushSpeech drops queued speech cleanly.
      const heldInert = holdFrames();
      try {
        flushSync(() => root3.render(makeRows(27)));
        host3.inert = true;
      } finally {
        heldInert.release();
      }
      await flushTasks();
      expect(live3.textContent ?? "").not.toContain("Isolated 26");
      host3.inert = false;
    } finally {
      liveObserver.disconnect();
    }
  });

  it("defers received tail-append follow and pinned windowed sync by one microtask so mount-microtask height settles in a single scroll write while keeping user sends and unpinned arrivals synchronous", async () => {
    const SettlingRow = ({ id, role }: { id: string; role: "assistant" | "user" }) => (
      // Simulate a row whose mount microtask folds/measures to its final height before paint.
      <Message id={id} variant="chat" role={role} name={role === "user" ? "Ana" : "Ouro"}>
        <div
          ref={(node) => {
            if (node && node.dataset.settled !== "1") {
              node.dataset.settled = "1";
              queueMicrotask(() => {
                if (node.isConnected) node.style.height = "180px";
              });
            }
          }}
          style={{ height: 40 }}
        >
          {`Message ${id}`}
        </div>
      </Message>
    );

    // 1) Windowed pinned list: a received assistant row that grows in a mount microtask scrolls ONCE straight to its settled height.
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const heightCache = new Map<string, number>();
    const baseWindowed = Array.from({ length: 25 }, (_, i) => ({ id: `w-${i}`, role: (i % 2 ? "assistant" : "user") as "assistant" | "user" }));
    const renderWindowed = (rows: Array<{ id: string; role: "assistant" | "user"; settling?: boolean }>, cache?: Map<string, number>) => (
      <MessageList label="Windowed" heightCache={cache} springy={false} style={{ height: 300, width: 360 }}>
        {rows.map((row) =>
          row.settling ? (
            <SettlingRow key={row.id} id={row.id} role={row.role} />
          ) : (
            <Message key={row.id} id={row.id} variant="chat" role={row.role} name={row.role === "user" ? "Ana" : "Ouro"} style={{ height: 50, boxSizing: "border-box" }}>
              {row.id}
            </Message>
          ),
        )}
      </MessageList>
    );
    await act(async () => root.render(renderWindowed(baseWindowed, heightCache)));
    await frames(2);
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    const protoTop = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    const writes: number[] = [];
    Object.defineProperty(scroller, "scrollTop", {
      configurable: true,
      get: () => protoTop.get!.call(scroller),
      set: (value: number) => {
        const before = protoTop.get!.call(scroller);
        protoTop.set!.call(scroller, value);
        const after = protoTop.get!.call(scroller);
        if (Math.abs(after - before) > 2) writes.push(after);
      },
    });
    try {
      flushSync(() => root.render(renderWindowed([...baseWindowed, { id: "w-incoming", role: "assistant", settling: true }], heightCache)));
      // Drain only microtasks (no animation frame / ResizeObserver yet): deferred windowSync measures the settled height and scrolls once before paint.
      for (let i = 0; i < 6; i++) await Promise.resolve();
      expect([...heightCache.keys()].some((key) => key.includes("w-incoming"))).toBe(true);
      await frames(2);
      // One scroll write straight to the settled 180 px height (not two writes: provisional 40 px then 180 px).
      expect(writes).toHaveLength(1);
      expect(scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight).toBeLessThanOrEqual(1);
    } finally {
      delete (scroller as { scrollTop?: number }).scrollTop;
    }

    // 2) Short non-windowed list: a received row whose mount microtask pushes the list past one screen lands at the end before frame 1.
    const host2 = document.createElement("div");
    document.body.append(host2);
    hosts.push(host2);
    const root2 = createRoot(host2);
    roots.push(root2);
    await act(async () =>
      root2.render(
        <MessageList label="Short" windowing={false} springy={false} style={{ height: 200, width: 360 }}>
          <Message key="s-0" id="s-0" variant="chat" role="assistant" name="Ouro" style={{ height: 50, boxSizing: "border-box" }}>
            First
          </Message>
        </MessageList>,
      ),
    );
    const scroller2 = host2.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    expect(scroller2.scrollHeight).toBeLessThanOrEqual(scroller2.clientHeight);
    flushSync(() =>
      root2.render(
        <MessageList label="Short" windowing={false} springy={false} style={{ height: 200, width: 360 }}>
          <Message key="s-0" id="s-0" variant="chat" role="assistant" name="Ouro" style={{ height: 50, boxSizing: "border-box" }}>
            First
          </Message>
          <SettlingRow key="s-1" id="s-1" role="assistant" />
        </MessageList>,
      ),
    );
    // Drain only microtasks (no animation frame / ResizeObserver yet): deferred moves hold() lands at bottom before frame 1.
    for (let i = 0; i < 6; i++) await Promise.resolve();
    expect(scroller2.scrollHeight).toBeGreaterThan(scroller2.clientHeight);
    expect(scroller2.scrollHeight - scroller2.scrollTop - scroller2.clientHeight).toBeLessThanOrEqual(1);

    // 3) User sends stay synchronous in moves (even in a short list), and unpinned windowed arrivals keep windowSync synchronous.
    const host3 = document.createElement("div");
    document.body.append(host3);
    hosts.push(host3);
    const root3 = createRoot(host3);
    roots.push(root3);
    await act(async () =>
      root3.render(
        <MessageList label="Send" windowing={false} springy={false} style={{ height: 140, width: 360 }}>
          <Message key="u-0" id="u-0" variant="chat" role="assistant" name="Ouro" style={{ height: 80, boxSizing: "border-box" }}>
            Hello
          </Message>
        </MessageList>,
      ),
    );
    const scroller3 = host3.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    const content3 = scroller3.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    let contentStyleReads = 0;
    let scrolledInSameMicrotask = false;
    const afterMoves = new MutationObserver(() => {
      scrolledInSameMicrotask = scroller3.scrollTop > 0;
    });
    afterMoves.observe(content3, { childList: true, subtree: true });
    const origComputed = window.getComputedStyle.bind(window);
    const computedSpy = vi.spyOn(window, "getComputedStyle").mockImplementation((el, pseudo) => {
      if (el === content3) contentStyleReads++;
      return origComputed(el, pseudo);
    });
    try {
      flushSync(() =>
        root3.render(
          <MessageList label="Send" windowing={false} springy={false} style={{ height: 140, width: 360 }}>
            <Message key="u-0" id="u-0" variant="chat" role="assistant" name="Ouro" style={{ height: 80, boxSizing: "border-box" }}>
              Hello
            </Message>
            <Message key="u-1" id="u-1" variant="chat" role="user" name="Ana" style={{ height: 120, boxSizing: "border-box" }}>
              Sent synchronously
            </Message>
          </MessageList>,
        ),
      );
      for (let i = 0; i < 6; i++) await Promise.resolve();
      // A user send runs hold() synchronously inside moves(), before any deferred queueMicrotask.
      expect(scrolledInSameMicrotask).toBe(true);
      // On a non-windowed tail append, only moves -> hold() -> keepWhole() runs (no extra deferred windowSync pass).
      expect(contentStyleReads).toBe(1);
      expect(scroller3.scrollHeight - scroller3.scrollTop - scroller3.clientHeight).toBeLessThanOrEqual(1);
    } finally {
      afterMoves.disconnect();
      computedSpy.mockRestore();
    }
    // Unmounting mid-microtask after a received tail append skips the deferred windowSync completely.
    const host4 = document.createElement("div");
    document.body.append(host4);
    hosts.push(host4);
    const root4 = createRoot(host4);
    roots.push(root4);
    await act(async () => root4.render(renderWindowed(baseWindowed)));
    const content4 = host4.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    flushSync(() => root4.render(renderWindowed([...baseWindowed, { id: "w-unmount", role: "assistant" }])));
    flushSync(() => root4.unmount());
    let detachedReads = 0;
    const origComputed4 = window.getComputedStyle.bind(window);
    const detachedSpy = vi.spyOn(window, "getComputedStyle").mockImplementation((el, pseudo) => {
      if (el === content4) detachedReads++;
      return origComputed4(el, pseudo);
    });
    try {
      for (let i = 0; i < 6; i++) await Promise.resolve();
      expect(detachedReads).toBe(0);
    } finally {
      detachedSpy.mockRestore();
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

  it("updates cold-open row heights in place without a redundant setMeasured re-render when estimateItemHeight covers undrawn slots", async () => {
    const mountList = async (node: ReactNode) => {
      const host = document.createElement("div");
      document.body.append(host);
      hosts.push(host);
      const root = createRoot(host);
      roots.push(root);
      await act(async () => root.render(node));
      const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
      return { scroller, rerender: (next: ReactNode) => act(async () => root.render(next)) };
    };
    const items = Array.from({ length: 60 }, (_, id) => ({ id, text: `Message ${id}` }));
    let estimateCalls = 0;
    let skipEstimateFor: string | null = null;
    const estimateItemHeight = (key: string) => {
      estimateCalls++;
      return key === skipEstimateFor ? undefined : 72;
    };
    const cache = new Map<string, number>();
    // Seed a differing bucket entry on a drawn slot (59) so bucketInvariant ignores already-drawn slots.
    cache.set(`.$59\0${360}`, 200);
    const makeList = (list: typeof items, width = 360) => (
      <MessageList label="Cold estimate" style={{ height: 400, width }} heightCache={cache} estimateItemHeight={estimateItemHeight}>
        {list.map((item) => (
          <Message
            key={item.id}
            id={`cold-${item.id}`}
            role={item.id % 2 ? "assistant" : "user"}
            name={item.id % 2 ? "Ouro" : "Ana"}
            style={{ height: item.id === 60 ? 220 : 110, boxSizing: "border-box" }}
          >
            {item.text}
          </Message>
        ))}
      </MessageList>
    );
    const { scroller, rerender } = await mountList(makeList(items));
    await settle(scroller);
    // Cold open with estimateItemHeight builds fallbacks once (60 keys) instead of re-running setMeasured after measuring drawn slots.
    expect(estimateCalls).toBe(60);
    // Measured heights were stored in place and recorded into heightCache, including the measured average estimate (110, not 96 or 72).
    expect([...cache.keys()].some((k) => k.startsWith(".$59\0"))).toBe(true);
    expect(cache.get("\0estimate")).toBeCloseTo(110, 0);
    const scrollHeightBefore = scroller.scrollHeight;
    const measuredBefore = new Set([...cache.keys()].filter((k) => k.startsWith(".$")).map((k) => k.split("\0")[0])).size;
    // Seed a stale old-bucket entry (bucket 0) and drop estimateItemHeight for off-screen key 0 while appending a tall 220 px row:
    // measured.bucket === 360 and estimated.current === true keep this pass in place (one fallback pass over unmeasured keys, no extra setMeasured render),
    // key 0 falls back to measured.estimate (110 -> +38 px over 72, not default 96 -> +24 px), and CACHED_ESTIMATE stays fixed at 110.
    cache.set(`.$0\0${0}`, 222);
    skipEstimateFor = "0";
    const extended = [...items, { id: 60, text: "Tall newest reply" }];
    await rerender(makeList(extended));
    await settle(scroller);
    expect(estimateCalls).toBe(60 + (extended.length - measuredBefore));
    expect(Math.abs(scroller.scrollHeight - scrollHeightBefore - 274)).toBeLessThanOrEqual(4);
    expect(cache.get("\0estimate")).toBeCloseTo(110, 0);
    // Scroll to the top so key 0 is measured in measured.heights, return to bottom so key 0 is off-screen, seed a different cache
    // entry at bucket 480 for key 0, and resize to 480 px: measured.heights already holds key 0, so bucketInvariant stays true.
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    scroller.scrollTop = scroller.scrollHeight;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const callsBeforeResize = estimateCalls;
    cache.set(`.$0\0${480}`, 300);
    (scroller.parentElement as HTMLElement).style.width = "480px";
    await settle(scroller);
    expect(estimateCalls).toBe(callsBeforeResize);
    // When a pre-seeded cache has a width-bucket mismatch for an undrawn unmeasured slot (only old bucket or only new bucket),
    // the fallback setMeasured path still runs.
    for (const [prefix, seedKey] of [
      ["bwo", `.$0\0${240}`],
      ["bwn", `.$0\0${360}`],
    ] as const) {
      const widthCache = new Map<string, number>();
      widthCache.set("\0width", 240);
      widthCache.set(seedKey, 260);
      const widthEstimate = vi.fn(() => 72);
      const bucketed = await mountList(
        <MessageList label="Bucket switch" style={{ height: 400, width: 360 }} heightCache={widthCache} estimateItemHeight={widthEstimate}>
          {items.map((item) => (
            <Message key={item.id} id={`${prefix}-${item.id}`} role={item.id % 2 ? "assistant" : "user"} name={item.id % 2 ? "Ouro" : "Ana"}>
              {item.text}
            </Message>
          ))}
        </MessageList>,
      );
      await settle(bucketed.scroller);
      expect(widthEstimate.mock.calls.length).toBeGreaterThan(60);
    }
    // When estimateItemHeight falls through for an undrawn key and scalar estimatedItemHeight covers it,
    // cold-open measurements still stay in place without a redundant setMeasured fallback pass.
    let scalarCalls = 0;
    const scalar = await mountList(
      <MessageList
        label="Cold scalar fallback"
        style={{ height: 400, width: 360 }}
        estimatedItemHeight={72}
        estimateItemHeight={(key) => {
          scalarCalls++;
          return key === "0" ? undefined : 72;
        }}
      >
        {items.map((item) => (
          <Message key={item.id} id={`cs-${item.id}`} role={item.id % 2 ? "assistant" : "user"} name={item.id % 2 ? "Ouro" : "Ana"} style={{ height: 110, boxSizing: "border-box" }}>
            {item.text}
          </Message>
        ))}
      </MessageList>,
    );
    await settle(scalar.scroller);
    expect(scalarCalls).toBe(60);
  });

  it("commits same-conversation prepends and appends in a single render pass while keeping switches, re-keys, and cache swaps on state", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const MemoRow = memo(function MemoRow({ id }: { id: string; dateTime?: string | undefined }) {
      return (
        <Message id={id} role="assistant" name="Ouro" style={{ height: 50, boxSizing: "border-box" }}>
          {`Message ${id}`}
        </Message>
      );
    });
    const renderList = (ids: string[], probeId: string, conversation: string, heightCache?: Map<string, number>) => (
      <MessageList label="Track" conversation={conversation} heightCache={heightCache} style={{ height: 300, width: 360 }}>
        {ids.map((id) => (
          <MemoRow key={id} id={id} dateTime={id === probeId ? "2026-01-01T12:00:00Z" : undefined} />
        ))}
      </MessageList>
    );
    const cacheA = new Map<string, number>();
    const cacheB = new Map<string, number>();
    const idsFor = (prefix: string, from: number, count: number) => Array.from({ length: count }, (_, i) => `${prefix}-${from + i}`);
    // Empty mount with cacheA -> first windowed messages (40 rows, > overscan above bottom) with cacheB exercises cacheSwapped without opening.
    await act(async () => root.render(renderList([], "", "a", cacheA)));
    await act(async () => root.render(renderList(idsFor("a", 10, 40), "a-49", "a", cacheB)));
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await settle(scroller);

    // Same-conversation prepend above overscan and synchronous tail append each render MessageList once (no render-time setTrack double render).
    const isoSpy = vi.spyOn(Date.prototype, "toISOString");
    try {
      isoSpy.mockClear();
      await act(async () => root.render(renderList(idsFor("a", 8, 42), "a-49", "a", cacheB)));
      expect(isoSpy).toHaveBeenCalledTimes(1);

      isoSpy.mockClear();
      flushSync(() => root.render(renderList(idsFor("a", 8, 43), "a-49", "a", cacheB)));
      expect(isoSpy).toHaveBeenCalledTimes(1);
      await settle(scroller);

      // Switching conversations updates stateTrack (reopening at the newest message), and a follow-up append stays in one pass.
      await act(async () => {
        scroller.scrollTop = 0;
        scroller.dispatchEvent(new Event("scroll"));
      });
      await act(async () => root.render(renderList(idsFor("b", 0, 40), "b-39", "b", cacheB)));
      await settle(scroller);
      expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeLessThanOrEqual(2);

      isoSpy.mockClear();
      flushSync(() => root.render(renderList(idsFor("b", 0, 41), "b-39", "b", cacheB)));
      expect(isoSpy).toHaveBeenCalledTimes(1);
      await settle(scroller);

      // Full re-key under the same conversation updates stateTrack cleanly without looping.
      await act(async () => root.render(renderList(idsFor("r", 0, 41), "r-40", "b", cacheB)));
      await settle(scroller);
      expect(scroller.querySelector("#r-40")).not.toBeNull();
    } finally {
      isoSpy.mockRestore();
    }
  });

  it("marks the scroller while a far jump's band widens, slice by slice, and clears it only once the band covers both edges", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const rows = Array.from({ length: 120 }, (_, i) => (
      <Message key={`w${i}`} id={`w${i}`} role="assistant" name="Ouro" style={{ height: 50, boxSizing: "border-box" }}>
        {`Row ${i}`}
      </Message>
    ));
    await act(async () =>
      root.render(
        <MessageList label="Widening" style={{ height: 400, width: 360 }}>
          {rows}
        </MessageList>,
      ),
    );
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await settle(scroller);
    const slotKeys = () => [...scroller.querySelectorAll("[data-ouro-message-list-slot]")].map((el) => el.getAttribute("data-ouro-message-list-slot"));
    const marks: boolean[] = [];
    const observer = new MutationObserver(() => marks.push(scroller.hasAttribute("data-ouro-message-list-drawing")));
    observer.observe(scroller, { attributes: true, attributeFilter: ["data-ouro-message-list-drawing"] });
    try {
      // Held, the frame the far jump's widen waits for cannot run: the mark is on before any row past the view draws.
      const held = holdFrames();
      try {
        await act(async () => {
          scroller.scrollTop = 3000;
          scroller.dispatchEvent(new Event("scroll"));
        });
        expect(scroller.hasAttribute("data-ouro-message-list-drawing"), "the band waits for its widen's frame").toBe(true);
      } finally {
        held.release();
      }
      await expect.poll(() => marks.length >= 2 && !scroller.hasAttribute("data-ouro-message-list-drawing")).toBe(true);
    } finally {
      observer.disconnect();
    }
    expect(marks, "on while the band widens, then off once, not off between its slices").toEqual([true, false]);
    // Once the mark is off the band draws no more: the old two-frame settle finds the same rows.
    const atClear = slotKeys();
    await settle(scroller);
    expect(slotKeys()).toEqual(atClear);
    // The unbroken run of rows around the view, leaving out rows kept from before the jump and the newest, which always draws.
    const view = scroller.getBoundingClientRect();
    const drawn = [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].map((message) => ({ row: Number(message.id.slice(1)), box: message.getBoundingClientRect() }));
    const boxes = drawn.map(({ box }) => box);
    let first = boxes.findIndex((box) => box.bottom > view.top);
    let last = first;
    while (first > 0 && drawn[first - 1]!.row === drawn[first]!.row - 1) first--;
    while (last < drawn.length - 1 && drawn[last + 1]!.row === drawn[last]!.row + 1) last++;
    expect(view.top - boxes[first]!.top, "rows drawn past the view's top").toBeGreaterThanOrEqual(200);
    expect(boxes[last]!.bottom - view.bottom, "rows drawn past the view's bottom").toBeGreaterThanOrEqual(200);
  });

  it("transitions a well-buffered reader scroll band slide asynchronously while keeping far jumps synchronous", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const rows = Array.from({ length: 120 }, (_, i) => (
      <Message key={`m${i}`} id={`m${i}`} role="assistant" name="Ouro" style={{ height: 50, boxSizing: "border-box" }}>
        {`Row ${i}`}
      </Message>
    ));
    await act(async () =>
      root.render(
        <MessageList label="Buffered" style={{ height: 400, width: 360 }}>
          {rows}
        </MessageList>,
      ),
    );
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await settle(scroller);
    const slotKeys = () => [...scroller.querySelectorAll("[data-ouro-message-list-slot]")].map((el) => el.getAttribute("data-ouro-message-list-slot"));
    // The reader's wheel, then the scroll it starts. The list takes a scroll for the reader's only within 150 ms of their input
    // on the page's clock, which a loaded runner can pass between two statements (ourostack/ouro-ui#6740), and then commits
    // the band as code's, synchronously. A reader's scroll follows the wheel at once, so the clock is held across both.
    const readerScroll = (deltaY: number, to: (top: number) => number) => {
      const at = performance.now();
      const clock = vi.spyOn(performance, "now").mockReturnValue(at);
      try {
        scroller.dispatchEvent(new WheelEvent("wheel", { deltaY, bubbles: true }));
        flushSync(() => {
          scroller.scrollTop = to(scroller.scrollTop);
          scroller.dispatchEvent(new Event("scroll"));
        });
      } finally {
        clock.mockRestore();
      }
    };

    // At the bottom edge (drawnTo === lastIndex, 150px < 200px safePx below view), a -150px reader scroll past the
    // 60px hysteresis + 66px row height still transitions via lastIndex === keys.length - 1.
    const bottomKeys = slotKeys();
    readerScroll(-150, (top) => top - 150);
    expect(slotKeys()).toEqual(bottomKeys);
    await expect.poll(slotKeys).not.toEqual(bottomKeys);

    // Jump to the middle and settle so >= 800px overscan covers both viewport edges while rows above stay unmeasured.
    await act(async () => {
      scroller.scrollTop = 3000;
      scroller.dispatchEvent(new Event("scroll"));
    });
    await settle(scroller);
    const beforeKeys = slotKeys();

    // Reader wheel scroll with >= 200px mounted buffer transitions setBand asynchronously (not committed synchronously inside flushSync).
    readerScroll(-240, () => 2760);
    expect(slotKeys()).toEqual(beforeKeys);
    await expect.poll(slotKeys).not.toEqual(beforeKeys);

    // A far jump commits its new band synchronously inside flushSync.
    const midKeys = slotKeys();
    flushSync(() => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(slotKeys()).not.toEqual(midKeys);
    await settle(scroller);
  });

  it("bounds off-screen drip slices to 2 rows / 160 px and keeps announcements accurate across windowing redraws", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const makeRows = (from: number, count: number) =>
      Array.from({ length: count }, (_, offset) => {
        const id = from + offset;
        return (
          <Message key={`d${id}`} id={`d${id}`} role="assistant" name="Ouro" style={{ height: 100, boxSizing: "border-box" }}>
            {`Drip ${id}`}
          </Message>
        );
      });
    await act(async () =>
      root.render(
        <MessageList label="Drip" style={{ height: 400, width: 360 }}>
          {makeRows(0, 80)}
        </MessageList>,
      ),
    );
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await settle(scroller);
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new Event("scroll"));
    });
    await settle(scroller);

    // Prepend 40 older 100px rows (extent 116px each; 2 rows = 232px > 160px): each drip frame mounts 1 row (<= 160px).
    const frames = holdFrames();
    try {
      await act(async () =>
        root.render(
          <MessageList label="Drip" style={{ height: 400, width: 360 }}>
            {makeRows(-40, 120)}
          </MessageList>,
        ),
      );
      const olderCount = () => [...scroller.querySelectorAll('[data-ouro="message"]')].filter((el) => Number(el.id.slice(1)) < 0).length;
      expect(olderCount()).toBe(0);
      frames.step();
      frames.step();
      await expect.poll(olderCount).toBeGreaterThan(0);
      expect(olderCount()).toBe(1);
    } finally {
      frames.release();
    }
    await settle(scroller);

    // Pure windowing redraw emits no announcements; a genuinely new message afterwards still announces.
    const live = document.querySelector<HTMLElement>("[data-ouro-message-list-live]")!;
    const spoken: string[] = [];
    const obs = new MutationObserver((records) => {
      for (const r of records) for (const node of r.addedNodes) if (node.textContent) spoken.push(node.textContent);
    });
    obs.observe(live, { childList: true, subtree: true });
    try {
      // Scrolling within the same keys uses the direct-slot fast path and skips re-reading content on already-known rows.
      const keptRow = scroller.querySelector<HTMLElement>("#d79")!;
      const querySpy = vi.spyOn(keptRow, "querySelector");
      await act(async () => {
        scroller.scrollTop = scroller.scrollHeight;
        scroller.dispatchEvent(new Event("scroll"));
      });
      await settle(scroller);
      expect(spoken).toEqual([]);
      expect(querySpy.mock.calls.filter(([sel]) => sel === "[data-ouro-message-content]")).toHaveLength(0);
      querySpy.mockRestore();

      // An aria-busy attribute mutation on a message (target !== content) must refresh cached text (directSlots = false),
      // so swapping its key to the same finished text afterwards stays silent rather than re-announcing.
      await act(async () =>
        root.render(
          <MessageList label="Drip" style={{ height: 400, width: 360 }}>
            {[
              ...makeRows(-40, 120),
              <Message key="s1" id="s1" role="assistant" name="Ouro" streaming style={{ height: 100, boxSizing: "border-box" }}>
                Half...
              </Message>,
            ]}
          </MessageList>,
        ),
      );
      await act(async () =>
        root.render(
          <MessageList label="Drip" style={{ height: 400, width: 360 }}>
            {[
              ...makeRows(-40, 120),
              <Message key="s1" id="s1" role="assistant" name="Ouro" style={{ height: 100, boxSizing: "border-box" }}>
                Complete answer
              </Message>,
            ]}
          </MessageList>,
        ),
      );
      await expect.poll(() => spoken.filter((text) => text.includes("Complete answer"))).toHaveLength(1);
      await act(async () =>
        root.render(
          <MessageList label="Drip" style={{ height: 400, width: 360 }}>
            {[
              ...makeRows(-40, 120),
              <Message key="s2" id="s2" role="assistant" name="Ouro" style={{ height: 100, boxSizing: "border-box" }}>
                Complete answer
              </Message>,
            ]}
          </MessageList>,
        ),
      );
      await settle(scroller);
      expect(spoken.filter((text) => text.includes("Complete answer"))).toHaveLength(1);

      // Scroll up, arrive an assistant reply (mounts JumpRoom as content.lastElementChild), then send a user reply:
      // moves' tail-walk skips trailing JumpRoom to find the new user message and auto-follows to the bottom.
      await act(async () => {
        scroller.scrollTop = 0;
        scroller.dispatchEvent(new Event("scroll"));
      });
      await settle(scroller);
      await act(async () =>
        root.render(
          <MessageList label="Drip" style={{ height: 400, width: 360 }}>
            {makeRows(-40, 121)}
          </MessageList>,
        ),
      );
      await expect.poll(() => spoken.join(" ")).toContain("Drip 80");
      await expect.poll(() => host.querySelector("[data-ouro-message-list-jump-room]")).not.toBeNull();
      await act(async () =>
        root.render(
          <MessageList label="Drip" style={{ height: 400, width: 360 }}>
            {[
              ...makeRows(-40, 121),
              <Message key="u-send" id="u-send" role="user" name="Ana" style={{ height: 100, boxSizing: "border-box" }}>
                My reply
              </Message>,
            ]}
          </MessageList>,
        ),
      );
      await settle(scroller);
      expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeLessThanOrEqual(2);
    } finally {
      obs.disconnect();
    }
  });

  it("re-places the Tab stop onto a visible row when a far scroll's windowed band mounts after the scroll event", async () => {
    const view = (items: { id: string; text: string }[]) => (
      <MessageList label="Far scroll" springy={false} style={{ height: 220, width: 360 }}>
        {items.map((item) => (
          <Message key={item.id} id={item.id} role="assistant" name="Ouro" style={{ minHeight: 260 }}>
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
    const items = Array.from({ length: 40 }, (_, index) => ({ id: `f-${index}`, text: `Row ${index}` }));
    await act(async () => root.render(view(items)));
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await settle(scroller);
    expect(scroller.querySelector("#f-0")).toBeNull();
    expect(scroller.querySelector("#f-39")?.getAttribute("tabindex")).toBe("0");

    // Hold animation frames while jumping to an undrawn band so the scroll event runs before React mounts the new band,
    // and suppress any delayed browser scroll event so only the band's own DOM commit can re-place the Tab stop.
    const held = holdFrames();
    let blockFollowUpScroll = false;
    const stopFollowUpScroll = (event: Event) => {
      if (blockFollowUpScroll) event.stopImmediatePropagation();
    };
    scroller.addEventListener("scroll", stopFollowUpScroll, true);
    try {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new Event("scroll"));
      blockFollowUpScroll = true;
      expect(scroller.querySelector("#f-0")).toBeNull();
      expect(scroller.querySelector("#f-39")?.getAttribute("tabindex")).toBe("0");
      held.release();
      await expect.poll(() => scroller.querySelector("#f-0")).not.toBeNull();
      // The band commit itself re-placed the Tab stop onto visible #f-0 (partially in view, taller than the 220px viewport)
      // instead of leaving it on off-screen #f-39.
      expect(scroller.querySelector("#f-39")?.getAttribute("tabindex")).toBe("-1");
      expect(scroller.querySelector("#f-0")?.getAttribute("tabindex")).toBe("0");

      // A later tail arrival that unmounts #f-39 triggers no follow-up layout read in the MutationObserver microtask.
      let reads = 0;
      const origRect = scroller.getBoundingClientRect.bind(scroller);
      const rectSpy = vi.spyOn(scroller, "getBoundingClientRect").mockImplementation(() => {
        reads++;
        return origRect();
      });
      try {
        flushSync(() => root.render(view([...items, { id: "f-40", text: "Row 40" }])));
        const commitReads = reads;
        await Promise.resolve();
        await Promise.resolve();
        expect(reads).toBe(commitReads);
      } finally {
        rectSpy.mockRestore();
      }
    } finally {
      held.release();
      scroller.removeEventListener("scroll", stopFollowUpScroll, true);
    }
  });

  it("toggles Jump to latest without re-rendering MessageList or re-running divider passes", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const actions = createRef<MessageListActions>();
    const rows = Array.from({ length: 16 }, (_, i) => (
      <Message key={`j${i}`} id={`j${i}`} role="assistant" name="Ouro" dateTime={i === 15 ? "2026-06-15T10:00:00Z" : undefined} style={{ height: 80, boxSizing: "border-box" }}>
        {`Jump row ${i}`}
      </Message>
    ));
    await act(async () =>
      root.render(
        <MessageList label="Jump leaf" actionsRef={actions} style={{ height: 360, width: 360 }}>
          {rows}
        </MessageList>,
      ),
    );
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await settle(scroller);

    // Reserving jump room via reveal while scrolled < 120px up (pill never shown yet) must keep JumpRoom unmounted.
    await act(async () => {
      scroller.scrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight - 20);
      scroller.dispatchEvent(new Event("scroll"));
    });
    let revealed!: Promise<boolean>;
    await act(async () => {
      revealed = actions.current!.reveal("j14", { block: "nearest" });
    });
    expect(await revealed).toBe(true);
    expect(host.querySelector("[data-ouro-message-list-jump]")).toBeNull();
    expect(host.querySelector("[data-ouro-message-list-jump-room]")).toBeNull();

    const spy = vi.spyOn(Date.prototype, "toISOString");
    await act(async () => {
      scroller.scrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight - 400);
      scroller.dispatchEvent(new Event("scroll"));
    });
    await expect.poll(() => host.querySelector<HTMLButtonElement>("[data-ouro-message-list-jump]")).not.toBeNull();
    expect(host.querySelector("[data-ouro-message-list-jump-room]")).not.toBeNull();
    expect(spy).toHaveBeenCalledTimes(0);

    await act(async () => {
      scroller.scrollTop = scroller.scrollHeight;
      scroller.dispatchEvent(new Event("scroll"));
    });
    await expect.poll(() => host.querySelector("[data-ouro-message-list-jump]")).toBeNull();
    expect(spy).toHaveBeenCalledTimes(0);

    await act(async () => {
      scroller.scrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight - 400);
      scroller.dispatchEvent(new Event("scroll"));
    });
    await expect.poll(() => host.querySelector<HTMLButtonElement>("[data-ouro-message-list-jump]")).not.toBeNull();
    expect(spy).toHaveBeenCalledTimes(0);

    const jumpBtn = host.querySelector<HTMLButtonElement>("[data-ouro-message-list-jump]")!;
    await act(async () => jumpBtn.click());
    await expect.poll(() => host.querySelector("[data-ouro-message-list-jump]")).toBeNull();
    expect(document.activeElement?.id).toBe("j15");
  });

  it("reuses scroll-epoch geometry across keepAnchor and windowSync on steady scrolls inside the overscan band", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const rows = Array.from({ length: 120 }, (_, i) => (
      <Message key={`s${i}`} id={`s${i}`} role="assistant" name="Ouro" style={{ height: 100, boxSizing: "border-box" }}>
        {`Steady ${i}`}
      </Message>
    ));
    await act(async () =>
      root.render(
        <MessageList label="Steady scroll" estimatedItemHeight={100} style={{ height: 400, width: 360 }}>
          {rows}
        </MessageList>,
      ),
    );
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    await settle(scroller);

    // Move away from the bottom to seed the scroll-epoch cache and focus a visible row so keyboard place() bails out.
    const startTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight - 1600);
    await act(async () => {
      scroller.scrollTop = startTop;
      scroller.dispatchEvent(new Event("scroll"));
    });
    await settle(scroller);
    const visible = [...content.querySelectorAll<HTMLElement>('[data-ouro="message"]')].find((el) => {
      const box = el.getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      return box.top >= view.top && box.bottom <= view.bottom;
    })!;
    visible.focus({ preventScroll: true });

    // Two seed scrolls build viewSnap and anchor boxes inside this geometry epoch.
    scroller.scrollTop = startTop - 20;
    scroller.dispatchEvent(new Event("scroll"));
    scroller.scrollTop = startTop - 30;
    scroller.dispatchEvent(new Event("scroll"));

    const rectSpy = vi.spyOn(Element.prototype, "getBoundingClientRect");
    const clientRectsSpy = vi.spyOn(content, "getClientRects");
    const computedSpy = vi.spyOn(window, "getComputedStyle");
    for (let step = 1; step <= 4; step++) {
      scroller.scrollTop = startTop - 30 - step * 10;
      scroller.dispatchEvent(new Event("scroll"));
    }
    expect(rectSpy).toHaveBeenCalledTimes(0);
    expect(clientRectsSpy).toHaveBeenCalledTimes(0);
    expect(computedSpy.mock.calls.filter(([el]) => el === scroller)).toHaveLength(0);
    rectSpy.mockRestore();
    clientRectsSpy.mockRestore();
    computedSpy.mockRestore();

    // Growing a row above the view after steady scroll still holds the visible anchor within 1px.
    const anchorTopBefore = visible.getBoundingClientRect().top;
    const above = [...content.querySelectorAll<HTMLElement>('[data-ouro="message"]')].find((el) => el.getBoundingClientRect().bottom < scroller.getBoundingClientRect().top)!;
    above.style.height = "180px";
    await settle(scroller);
    expect(Math.abs(visible.getBoundingClientRect().top - anchorTopBefore)).toBeLessThanOrEqual(1);

    // Changing inline overflowAnchor invalidates the cached getComputedStyle(scroller) read on the next scroll.
    const anchorSpy = vi.spyOn(window, "getComputedStyle");
    scroller.style.overflowAnchor = "auto";
    scroller.scrollTop = Math.max(0, scroller.scrollTop - 10);
    scroller.dispatchEvent(new Event("scroll"));
    expect(anchorSpy.mock.calls.filter(([el]) => el === scroller).length).toBeGreaterThanOrEqual(1);
    anchorSpy.mockRestore();
  });

  it("coalesces rapid wheel rest timers onto one deadline timer and still pays carried offset after rest", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const rows = Array.from({ length: 30 }, (_, i) => (
      <Message key={`w${i}`} id={`w${i}`} role="assistant" name="Ouro" style={{ height: 80, boxSizing: "border-box" }}>
        {`Wheel ${i}`}
      </Message>
    ));
    await act(async () =>
      root.render(
        <MessageList label="Wheel rest" style={{ height: 320, width: 360 }}>
          {rows}
        </MessageList>,
      ),
    );
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    await settle(scroller);
    await act(async () => {
      scroller.scrollTop = 600;
      scroller.dispatchEvent(new Event("scroll"));
    });
    await settle(scroller);

    let fakeNow = 1_000_000;
    const nowSpy = vi.spyOn(performance, "now").mockImplementation(() => fakeNow);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const fakeSetTimeout = globalThis.setTimeout;
    const delays: number[] = [];
    globalThis.setTimeout = ((fn: TimerHandler, delay?: number, ...args: unknown[]) => {
      if (typeof delay === "number") delays.push(delay);
      return fakeSetTimeout(fn, delay, ...args);
    }) as typeof setTimeout;
    try {
      // First wheel arms one rest timer; growing a row above while turning carries via translate.
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -10, bubbles: true }));
      const firstRow = host.querySelector<HTMLElement>("#w0")!;
      firstRow.style.height = "160px";
      await expect.poll(() => content.style.translate).not.toBe("");
      // Five more wheel turns within the 80ms rest window extend the deadline without cancelling and re-arming setTimeout.
      for (let i = 0; i < 5; i++) {
        fakeNow += 15;
        vi.advanceTimersByTime(15);
        scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -10, bubbles: true }));
      }
      expect(delays.filter((delay) => delay === 80)).toHaveLength(1);
      // At t=90ms (80ms after the first turn, only 15ms after the last), the coalesced timer reschedules rather than paying early.
      fakeNow += 15;
      vi.advanceTimersByTime(15);
      await act(async () => {});
      expect(content.style.translate).not.toBe("");
      // Advancing past the extended deadline pays the carry back into scrollTop.
      fakeNow += 120;
      vi.advanceTimersByTime(120);
      await expect.poll(() => content.style.translate).toBe("");

      // When a trusted native scroll marks wheelScrolling and no scrollend arrives, onRestTimer keeps the carry
      // held until WHEEL_GAP (320ms) elapses after the last scroll, then clears wheelScrolling and pays it.
      if ("onscrollend" in scroller) {
        const blockScrollEnd = (e: Event) => e.stopImmediatePropagation();
        scroller.addEventListener("scrollend", blockScrollEnd, true);
        try {
          fakeNow += 1_000;
          scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -10, bubbles: true }));
          const secondRow = host.querySelector<HTMLElement>("#w1")!;
          secondRow.style.height = "160px";
          await expect.poll(() => content.style.translate).not.toBe("");
          const nativeScroll = new Promise<void>((resolve) => scroller.addEventListener("scroll", () => resolve(), { once: true }));
          scroller.scrollTop -= 10;
          await nativeScroll;
          // At 100ms (past WHEEL_REST=80ms, still within WHEEL_GAP=320ms), wheelScrolling stays true and holds translate.
          fakeNow += 100;
          vi.advanceTimersByTime(80);
          await frames(2);
          expect(content.style.translate).not.toBe("");
          // At 400ms (past WHEEL_GAP=320ms), onRestTimer clears wheelScrolling and pays the carry.
          fakeNow += 300;
          vi.advanceTimersByTime(80);
          await frames(2);
          expect(content.style.translate).toBe("");
        } finally {
          scroller.removeEventListener("scrollend", blockScrollEnd, true);
        }
      }
    } finally {
      globalThis.setTimeout = fakeSetTimeout;
      vi.useRealTimers();
      nowSpy.mockRestore();
    }
  });

  it("raises a focused message row to z-index 1 above unfocused siblings", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () =>
      root.render(
        <MessageList label="Focus stack" style={{ height: 300, width: 360 }}>
          <Message key="a" id="fa" role="assistant" name="Ouro">
            First message
          </Message>
          <Message key="b" id="fb" role="assistant" name="Ouro">
            Second message
          </Message>
        </MessageList>,
      ),
    );
    const first = host.querySelector<HTMLElement>("#fa")!;
    const second = host.querySelector<HTMLElement>("#fb")!;
    first.focus({ preventScroll: true });
    expect(getComputedStyle(first).zIndex).toBe("1");
    expect(getComputedStyle(second).zIndex).toBe("auto");
  });

  it("defers pinned single tail-append windowSync and unfocused aria-setsize rewrites past Frame 2 while keeping rapid sends mounted", async () => {
    const MemoRow = memo(function MemoRow({ id, role = "assistant", variant, continued }: { id: string; role?: "user" | "assistant" | undefined; dateTime?: string | undefined; variant?: "chat" | "post" | undefined; continued?: boolean | undefined }) {
      return (
        <Message id={id} role={role} variant={variant} continued={continued} name={role === "user" ? "Ana" : "Ouro"} style={{ height: 100, boxSizing: "border-box" }}>
          {`Row ${id}`}
        </Message>
      );
    });
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    let items: { id: string; role?: "user" | "assistant" | undefined; variant?: "chat" | "post" | undefined; continued?: boolean | undefined }[] = Array.from({ length: 100 }, (_, i) => ({ id: `pt-${i}`, variant: i === 99 ? "post" : undefined }));
    const view = (list: typeof items) => (
      <MessageList label="Pinned tail" estimatedItemHeight={100} springy={false} style={{ height: 400, width: 360 }}>
        {list.map((item) => (
          <MemoRow key={item.id} id={item.id} role={item.role} variant={item.variant} continued={item.continued} dateTime={item.id === "pt-99" ? "2026-06-15T10:00:00Z" : undefined} />
        ))}
      </MessageList>
    );
    await act(async () => root.render(view(items)));
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await expect.poll(() => host.querySelector("#pt-90")).not.toBeNull();
    await settle(scroller);
    const earlier = host.querySelector<HTMLElement>("#pt-95")!;
    expect(earlier.getAttribute("aria-setsize")).toBe("100");

    const heldFrames = holdFrames();
    try {
      const isoSpy = vi.spyOn(Date.prototype, "toISOString");
      const deliverOwnScroll = async (renderNext: () => void) => {
        const scrolled = new Promise<void>((resolve) => scroller.addEventListener("scroll", () => resolve(), { once: true }));
        await act(async () => renderNext());
        await act(async () => {
          await scrolled;
        });
      };
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        // First pinned single tail-append renders MessageList once without synchronous/microtask setBand eviction or aria-setsize rewrite on earlier rows, even after followEnd's own scroll event fires.
        items = [...items, { id: "pt-100", role: "user", variant: "chat" }];
        await deliverOwnScroll(() => root.render(view(items)));
        const pt100 = host.querySelector<HTMLElement>("#pt-100")!;
        expect(pt100).not.toBeNull();
        expect(pt100.parentElement!.hasAttribute("data-ouro-message-list-after-post")).toBe(true);
        expect(pt100.getAttribute("aria-posinset")).toBe("101");
        expect(pt100.getAttribute("aria-setsize")).toBe("101");
        expect(isoSpy).toHaveBeenCalledTimes(1);
        expect(earlier.getAttribute("aria-setsize")).toBe("100");

        // Second rapid continued send before Frame 2 fires keeps both newly sent rows mounted (pendingTailKeysRef), marks the previous slot's run edge, and keeps tailSync armed across its own followEnd scroll.
        items = [...items, { id: "pt-101", role: "user", variant: "chat", continued: true }];
        await deliverOwnScroll(() => root.render(view(items)));
        expect(host.querySelector("#pt-100")).not.toBeNull();
        expect(host.querySelector("#pt-101")).not.toBeNull();
        expect(pt100.parentElement!.hasAttribute("data-ouro-message-list-run-next")).toBe(true);
        expect(earlier.getAttribute("aria-setsize")).toBe("100");

        // After Frame 2 presents, runTail flushes aria-setsize synchronously, clears tailSyncRef, and updates the band cleanly.
        await act(async () => {
          heldFrames.step(16);
          heldFrames.step(16);
        });
        expect(earlier.getAttribute("aria-setsize")).toBe("102");
        expect(host.querySelector("#pt-100")).not.toBeNull();
        expect(host.querySelector("#pt-101")).not.toBeNull();
      } finally {
        vi.useRealTimers();
      }
      // Confirm runTail cleared tailSyncRef so a subsequent row resize runs windowSync immediately instead of staying suppressed.
      const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
      const rectsSpy = vi.spyOn(content, "getClientRects");
      host.querySelector<HTMLElement>("#pt-101")!.style.height = "150px";
      await expect.poll(() => rectsSpy.mock.calls.length).toBeGreaterThanOrEqual(1);
      rectsSpy.mockRestore();
    } finally {
      heldFrames.release();
    }
  });

  it("fast-paths single user tail-append announcements and keyboard marks without scanning all content slots", async () => {
    const MemoRow = memo(function MemoRow({ id, role = "assistant" }: { id: string; role?: "user" | "assistant" | undefined }) {
      return (
        <Message id={id} role={role} name={role === "user" ? "Ana" : "Ouro"} style={{ height: 100, boxSizing: "border-box" }}>
          {`Fast ${id}`}
        </Message>
      );
    });
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    let items: { id: string; role?: "user" | "assistant" }[] = Array.from({ length: 60 }, (_, i) => ({ id: `fp-${i}` }));
    const view = (list: typeof items) => (
      <MessageList label="Fast tail" estimatedItemHeight={100} springy={false} style={{ height: 400, width: 360 }}>
        {list.map((item) => (
          <MemoRow key={item.id} id={item.id} role={item.role} />
        ))}
      </MessageList>
    );
    await act(async () => root.render(view(items)));
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const live = document.querySelector<HTMLElement>("[data-ouro-message-list-live]")!;
    await expect.poll(() => host.querySelector("#fp-50")).not.toBeNull();
    await settle(scroller);

    const heldFrames = holdFrames();
    try {
      const qsaSpy = vi.spyOn(content, "querySelectorAll");
      items = [...items, { id: "fp-60", role: "user" }];
      await act(async () => root.render(view(items)));
      // Single pinned user tail-append skips full content slot, guard, announcement, and keyboard scans (only keepAnchor reads items).
      const selectors = qsaSpy.mock.calls.map(([sel]) => String(sel));
      expect(selectors.filter((sel) => sel.includes("data-ouro-message-list-slot"))).toHaveLength(0);
      expect(selectors.filter((sel) => sel.includes("focus-guard"))).toHaveLength(0);
      expect(selectors.length).toBeLessThanOrEqual(2);

      // Formatting the new bubble before the deferred sync is not another arrival.
      qsaSpy.mockClear();
      const emphasis = document.createElement("strong");
      emphasis.textContent = " edited";
      bubble("fp-60").append(emphasis);
      await Promise.resolve();
      expect(qsaSpy).not.toHaveBeenCalledWith(expect.stringContaining("data-ouro-message-list-item"));
      qsaSpy.mockRestore();

      // Flush Frame 2, then verify an assistant message still announces normally after the user fast path updated lastKeys/lastHeard.
      await act(async () => {
        heldFrames.step(16);
        heldFrames.step(16);
      });
    } finally {
      heldFrames.release();
    }
    const spoken: string[] = [];
    const obs = new MutationObserver(() => {
      if (live.textContent) spoken.push(live.textContent);
    });
    obs.observe(live, { childList: true, subtree: true, characterData: true });
    try {
      items = [...items, { id: "fp-61", role: "assistant" }];
      await act(async () => root.render(view(items)));
      await expect.poll(() => spoken.join(" ")).toContain("Fast fp-61");
    } finally {
      obs.disconnect();
    }
  });

  it("flushes deferred tail aria-setsize synchronously on focus and cancels deferred tail sync on reader scroll", async () => {
    const MemoRow = memo(function MemoRow({ id, role = "assistant" }: { id: string; role?: "user" | "assistant" | undefined }) {
      return (
        <Message id={id} role={role} name={role === "user" ? "Ana" : "Ouro"} style={{ height: 100, boxSizing: "border-box" }}>
          {`Sync ${id}`}
        </Message>
      );
    });
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    let items: { id: string; role?: "user" | "assistant" }[] = Array.from({ length: 60 }, (_, i) => ({ id: `sc-${i}` }));
    const view = (list: typeof items) => (
      <MessageList label="Cancel tail" estimatedItemHeight={100} springy={false} style={{ height: 400, width: 360 }}>
        {list.map((item) => (
          <MemoRow key={item.id} id={item.id} role={item.role} />
        ))}
      </MessageList>
    );
    await act(async () => root.render(view(items)));
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    await expect.poll(() => host.querySelector("#sc-50")).not.toBeNull();
    await settle(scroller);
    const earlier = host.querySelector<HTMLElement>("#sc-55")!;

    const heldFrames = holdFrames();
    try {
      items = [...items, { id: "sc-60", role: "user" }];
      await act(async () => root.render(view(items)));
      expect(earlier.getAttribute("aria-setsize")).toBe("60");
      // Focusing a row before Frame 2 flushes aria-setsize synchronously, and sending while focused updates aria-setsize without deferring.
      earlier.focus({ preventScroll: true });
      expect(earlier.getAttribute("aria-setsize")).toBe("61");
      items = [...items, { id: "sc-61", role: "user" }];
      await act(async () => root.render(view(items)));
      expect(earlier.getAttribute("aria-setsize")).toBe("62");
      earlier.blur();
      // Viewport resize during a pending tailSync still runs windowSync(false) before Frame 2 even with the 300ms fallback timer frozen.
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        items = [...items, { id: "sc-62", role: "user" }];
        await act(async () => root.render(view(items)));
        const clientRectsSpy = vi.spyOn(content, "getClientRects");
        const resized = new Promise<void>((resolve) => {
          const probe = new ResizeObserver((entries) => {
            if (entries.some((entry) => entry.contentRect.height <= 330)) {
              probe.disconnect();
              resolve();
            }
          });
          probe.observe(scroller);
        });
        host.querySelector<HTMLElement>('[data-ouro="message-list"]')!.style.height = "320px";
        await resized;
        expect(clientRectsSpy.mock.calls.length).toBeGreaterThanOrEqual(1);
        clientRectsSpy.mockRestore();
      } finally {
        vi.useRealTimers();
      }
      await act(async () => {
        heldFrames.step(16);
        heldFrames.step(16);
      });
      // Reader scrolling away after Frame 1 cancels pending Frame 2 tailSync cleanly and keeps scroll position.
      items = [...items, { id: "sc-63", role: "user" }];
      await act(async () => root.render(view(items)));
      await act(async () => heldFrames.step(16));
      const targetTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight - 500);
      await act(async () => {
        scroller.scrollTop = targetTop;
        scroller.dispatchEvent(new Event("scroll"));
      });
      await act(async () => {
        heldFrames.step(16);
        heldFrames.step(16);
      });
      expect(Math.abs(scroller.scrollTop - targetTop)).toBeLessThanOrEqual(2);
      expect(earlier.getAttribute("aria-setsize")).toBe("63");
    } finally {
      heldFrames.release();
    }
    // An assistant arrival while scrolled far up (outside the overscan band) mounts JumpRoom (content.lastElementChild),
    // and a follow-up single arrival skips that trailing non-slot node in lastSlotOf() instead of falling back to markSlots().
    await act(async () => {
      scroller.scrollTop = 2500;
      scroller.dispatchEvent(new Event("scroll"));
    });
    await settle(scroller);
    items = [...items, { id: "sc-64", role: "assistant" }];
    await act(async () => root.render(view(items)));
    await expect.poll(() => host.querySelector("[data-ouro-message-list-jump-room]")).not.toBeNull();
    expect(content.lastElementChild?.hasAttribute("data-ouro-message-list-slot")).toBe(false);
    const midSlot = host.querySelector<HTMLElement>("#sc-26")!.parentElement!;
    const slotToggleSpy = vi.spyOn(midSlot, "toggleAttribute");
    items = [...items, { id: "sc-65", role: "assistant" }];
    await act(async () => root.render(view(items)));
    expect(slotToggleSpy).toHaveBeenCalledTimes(0);
    slotToggleSpy.mockRestore();
  });

  it("checks the room for older messages once after a prepend and scrolls in the same frame", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const rows = Array.from({ length: 24 }, (_, i) => (
      <Message key={`hr-${i}`} id={`hr-${i}`} role="assistant" name="Ouro" style={{ height: 60, boxSizing: "border-box" }}>
        {`Room ${i}`}
      </Message>
    ));
    const view = (hasOlder: boolean, prepend = false) => (
      <MessageList label="Older room" hasOlder={hasOlder} springy={false} style={{ height: 300, width: 360 }}>
        {prepend && (
          <Message key="older" role="assistant" name="Ouro">
            Older
          </Message>
        )}
        {rows}
      </MessageList>
    );
    await act(async () => root.render(view(true)));
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await settle(scroller);
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new Event("scroll"));
    });
    await settle(scroller);
    const room = host.querySelector<HTMLElement>("[data-ouro-message-list-older-room]")!;
    expect(room).not.toBeNull();

    const heldFrames = holdFrames();
    const cancels = vi.spyOn(window, "cancelAnimationFrame");
    try {
      const rectSpy = vi.spyOn(room, "getBoundingClientRect");
      flushSync(() => root.render(view(false, true)));
      expect(rectSpy).not.toHaveBeenCalled();
      for (const top of [4, 8, 12, 16]) {
        scroller.scrollTop = top;
        scroller.dispatchEvent(new Event("scroll"));
      }
      expect(rectSpy).not.toHaveBeenCalled();
      await act(async () => heldFrames.step(16));
      expect(rectSpy).toHaveBeenCalledTimes(1);
      expect(host.querySelector("[data-ouro-message-list-older-room]")).not.toBeNull();

      // A later scroll past the room removes it on the next frame.
      scroller.scrollTop = 240;
      scroller.dispatchEvent(new Event("scroll"));
      await act(async () => heldFrames.step(16));
      expect(host.querySelector("[data-ouro-message-list-older-room]")).toBeNull();

      // Resuming pagination cancels a queued measurement, even when the same room stays mounted.
      await act(async () => root.render(view(true)));
      const nextRoom = host.querySelector<HTMLElement>("[data-ouro-message-list-older-room]")!;
      const nextRect = vi.spyOn(nextRoom, "getBoundingClientRect");
      flushSync(() => root.render(view(false, true)));
      flushSync(() => root.render(view(true, true)));
      scroller.dispatchEvent(new Event("scroll"));
      await act(async () => heldFrames.step(16));
      expect(nextRect).not.toHaveBeenCalled();
      expect(nextRoom.isConnected).toBe(true);

      // A prepend can leave the room above the view without a scroll event.
      flushSync(() => root.render(view(true)));
      flushSync(() => root.render(view(false, true)));
      expect(nextRect).not.toHaveBeenCalled();
      await act(async () => heldFrames.step(16));
      expect(nextRect).toHaveBeenCalledTimes(1);
      expect(nextRoom.isConnected).toBe(false);
      // Cancelling an absent handle would cancel frame zero after the browser's counter wraps.
      expect(cancels.mock.calls.every(([id]) => Number.isFinite(id))).toBe(true);

      // At the bottom no measurement or extra frame is needed.
      await act(async () => root.render(view(true, true)));
      await act(async () => {
        scroller.scrollTop = 0;
        scroller.dispatchEvent(new Event("scroll"));
      });
      await act(async () => root.render(view(false, true)));
      expect(host.querySelector("[data-ouro-message-list-older-room]")).not.toBeNull();
      await act(async () => {
        scroller.scrollTop = scroller.scrollHeight;
        scroller.dispatchEvent(new Event("scroll"));
      });
      expect(host.querySelector("[data-ouro-message-list-older-room]")).toBeNull();
    } finally {
      cancels.mockRestore();
      heldFrames.release();
    }
  });

  it("clears a redundant wheel floor after reading the anchor and the window", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const actions = createRef<MessageListActions>();
    const view = (n: number) => (
      <MessageList label="Floor clear" actionsRef={actions} springy={false} style={{ height: 300, width: 360 }}>
        {Array.from({ length: n }, (_, i) => (
          <Message key={`fc-${i}`} id={`fc-${i}`} role="assistant" name="Ouro" style={{ height: 60, boxSizing: "border-box" }}>
            {`Floor ${i}`}
          </Message>
        ))}
      </MessageList>
    );
    await act(async () => root.render(view(24)));
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const floorMark = host.querySelector<HTMLElement>("[data-ouro-message-list-floor]")!;
    await settle(scroller);
    await act(async () => {
      scroller.scrollTop = 200;
      scroller.dispatchEvent(new Event("scroll"));
    });
    await settle(scroller);

    let time = performance.now();
    const clock = vi.spyOn(performance, "now").mockImplementation(() => time);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const reads = vi.spyOn(scroller, "getBoundingClientRect");
      const writes = vi.spyOn(floorMark, "setAttribute");
      const leaveFloor = async () => {
        scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 20, bubbles: true }));
        expect(floorMark.getAttribute("data-ouro-message-list-floor")).toBe("held");
        // Advance past the wheel burst and its native frame, without running the rest timer.
        time += 1000;
        await frames(1);
        reads.mockClear();
        writes.mockClear();
      };
      // Check equality before appending: an arrival can still add space for Jump to latest on the next frame.
      await leaveFloor();
      expect(parseFloat(floorMark.style.top) + 1).toBe(content.offsetHeight);
      actions.current!.holdPlace();
      expect(floorMark.getAttribute("data-ouro-message-list-floor")).toBe("");
      expect(reads).toHaveBeenCalled();
      expect(writes.mock.invocationCallOrder[0]).toBeGreaterThan(reads.mock.invocationCallOrder.at(-1)!);

      // A shrink changes the scroll range, so the floor must go before the anchor is measured.
      await leaveFloor();
      const row = host.querySelector<HTMLElement>("#fc-4")!;
      row.style.display = "none";
      expect(parseFloat(floorMark.style.top) + 1).toBeGreaterThan(content.offsetHeight);
      actions.current!.holdPlace();
      expect(floorMark.getAttribute("data-ouro-message-list-floor")).toBe("");
      expect(writes.mock.invocationCallOrder[0]).toBeLessThan(reads.mock.invocationCallOrder[0]!);
      row.style.display = "";

      await leaveFloor();
      flushSync(() => root.render(view(25)));
      expect(floorMark.getAttribute("data-ouro-message-list-floor")).toBe("");
      expect(writes.mock.invocationCallOrder[0]).toBeGreaterThan(reads.mock.invocationCallOrder.at(-1)!);
    } finally {
      vi.useRealTimers();
      clock.mockRestore();
    }
  });

  it("reuses cached announcement text on pure older-page prepends into a windowed list while still announcing later arrivals", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const makeList = (from: number, to: number) => (
      <MessageList label="Prepend fast" estimatedItemHeight={100} springy={false} style={{ height: 400, width: 360 }}>
        {Array.from({ length: to - from }, (_, i) => {
          const id = from + i;
          return (
            <Message key={`pp-${id}`} id={`pp-${id}`} role={id === 60 ? "user" : "assistant"} name={id === 60 ? "Ana" : "Ouro"} style={{ height: 100, boxSizing: "border-box" }}>
              {`Prepend ${id}`}
            </Message>
          );
        })}
      </MessageList>
    );
    await act(async () => root.render(makeList(0, 60)));
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    const live = document.querySelector<HTMLElement>("[data-ouro-message-list-live]")!;
    await expect.poll(() => host.querySelector("#pp-50")).not.toBeNull();
    await settle(scroller);
    // At the start, the newly prepended rows enter the overscan; the newest row stays mounted.
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new Event("scroll"));
    });
    await settle(scroller);

    const tailReads = vi.spyOn(bubble("pp-59"), "textContent", "get");
    const spoken: string[] = [];
    const obs = new MutationObserver(() => {
      if (live.textContent) spoken.push(live.textContent);
    });
    obs.observe(live, { childList: true, subtree: true, characterData: true });
    try {
      await act(async () => root.render(makeList(-20, 60)));
      await settle(scroller);
      expect(host.querySelector("#pp--1")).not.toBeNull();
      expect(tailReads).not.toHaveBeenCalled();
      expect(spoken).toHaveLength(0);

      // The history keys must already be known: sending at the end need not scan earlier replies for streaming.
      await act(async () => {
        scroller.scrollTop = scroller.scrollHeight;
        scroller.dispatchEvent(new Event("scroll"));
      });
      await settle(scroller);
      const previous = vi.spyOn(host.querySelector<HTMLElement>("#pp-59")!, "getAttribute");
      flushSync(() => root.render(makeList(-20, 61)));
      await Promise.resolve();
      expect(previous).not.toHaveBeenCalledWith("aria-busy");
      await act(async () => root.render(makeList(-20, 62)));
      await expect.poll(() => spoken).toEqual([expect.stringContaining("Prepend 61")]);
    } finally {
      obs.disconnect();
    }
  });
});
