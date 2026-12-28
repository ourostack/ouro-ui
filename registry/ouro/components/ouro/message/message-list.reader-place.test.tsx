import { createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, type MessageListActions } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

async function settle(scroller: HTMLElement) {
  let last = "";
  await expect.poll(async () => {
    await frame();
    const now = `${scroller.scrollTop}|${scroller.scrollHeight}|${[...scroller.querySelectorAll("[data-ouro=message]")].map((node) => node.id).join(",")}`;
    const same = now === last;
    last = now;
    return same;
  }).toBe(true);
}

async function open(count = 300, timed = false) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const actions = createRef<MessageListActions>();
  const findScroller = () => host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  let target: number | null = null;
  let endMove: "clamp" | "advance" | null = null;
  let jumpDuringBand: (() => void) | null = null;
  let refreshRefs = false;
  let shifted = false;
  let shiftedTop = 0;
  let shiftedEnd = 0;
  const ref = (node: HTMLElement | null) => {
    if ((endMove !== null ? node !== null : node === null) && target !== null && !shifted) {
      shifted = true;
      const scroller = findScroller();
      if (jumpDuringBand !== null) {
        jumpDuringBand();
      } else if (endMove !== null) {
        const end = target + (endMove === "clamp" ? -500 : 500);
        scroller.style.flex = "none";
        scroller.style.height = `${scroller.scrollHeight - end}px`;
        scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight - (endMove === "clamp" ? 1 : 0);
      } else {
        scroller.scrollTop = target - 500;
      }
      shiftedTop = scroller.scrollTop;
      shiftedEnd = scroller.scrollHeight - scroller.clientHeight;
    }
  };
  const list = (conversation: string) => (
    <MessageList label="Conversation" conversation={conversation} actionsRef={actions} estimatedItemHeight={40} style={{ height: 400, width: 360 }}>
      {Array.from({ length: count }, (_, id) => (
        <Message key={`${conversation}-${id}`} id={`m${id}`} ref={refreshRefs ? (node) => ref(node) : ref} role="assistant" name="Ouro" dateTime={timed ? new Date(Date.UTC(2026, 0, 1, id)).toISOString() : undefined} style={{ height: 40, boxSizing: "border-box" }}>
          {`Message ${id}`}
        </Message>
      ))}
    </MessageList>
  );
  await act(async () => root.render(list("one")));
  const scroller = findScroller();
  await settle(scroller);
  return {
    scroller,
    grow(size: number) {
      count = size;
      flushSync(() => root.render(list("one")));
    },
    growWithFirstInput(size: number) {
      count = size;
      flushSync(() => {
        root.render(list("one"));
        scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" }));
      });
    },
    moveDuringBandChange(top: number, atEnd: "clamp" | "advance" | null = null, anotherInput = false) {
      target = top;
      endMove = atEnd;
      shifted = false;
      flushSync(() => {
        scroller.dispatchEvent(new Event("scroll"));
        if (anotherInput) scroller.dispatchEvent(new WheelEvent("wheel"));
      });
      expect(shifted).toBe(true);
      return { top: shiftedTop, end: shiftedEnd };
    },
    jumpDuringBandChange(top: number) {
      target = top;
      jumpDuringBand = actions.current!.jumpToNewest;
      shifted = false;
      flushSync(() => scroller.dispatchEvent(new Event("scroll")));
      expect(shifted).toBe(true);
      return shiftedTop;
    },
    commitBand() {
      flushSync(() => root.render(list("one")));
    },
    appendDuringUnchangedBand(top: number) {
      target = top;
      shifted = false;
      refreshRefs = true;
      count++;
      flushSync(() => root.render(list("one")));
      expect(shifted).toBe(true);
      return shiftedTop;
    },
    shrinkDuringBandChange(top: number) {
      target = top;
      shifted = false;
      count = 20;
      flushSync(() => root.render(list("one")));
      expect(shifted).toBe(true);
      return shiftedTop;
    },
    switchConversation(top: number) {
      target = top;
      flushSync(() => root.render(list("two")));
      expect(shifted).toBe(true);
    },
    jumpToLatest() {
      const button = [...host.querySelectorAll("button")].find((item) => item.textContent?.includes("Jump to latest"));
      expect(button).toBeDefined();
      flushSync(() => button!.click());
    },
  };
}

it("keeps the reader's scroll position when layout moves it during a band change", async () => {
  const { scroller, moveDuringBandChange } = await open();
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  scroller.scrollTop -= 4000;
  const chosen = scroller.scrollTop;
  moveDuringBandChange(chosen);
  expect(scroller.scrollTop).toBe(chosen);
  await settle(scroller);
  expect(Math.abs(scroller.scrollTop - chosen)).toBeLessThanOrEqual(1);
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
});

it("keeps the reader's place across a band change with time dividers", async () => {
  const { scroller, moveDuringBandChange } = await open(300, true);
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  scroller.scrollTop -= 4000;
  const chosen = scroller.scrollTop;
  const writes = vi.spyOn(scroller, "scrollTop", "set");
  const moved = moveDuringBandChange(chosen);
  expect(moved.top).toBe(chosen - 500);
  // The next window sync may move the scroll again to correct estimated row heights.
  expect(writes.mock.calls.slice(0, 2)).toEqual([[moved.top], [chosen]]);
  const view = scroller.getBoundingClientRect();
  const dividers = [...scroller.querySelectorAll<HTMLElement>("[data-slot=message-list-divider]")];
  expect(dividers.some((divider) => {
    const box = divider.getBoundingClientRect();
    return box.bottom > view.top && box.top < view.bottom;
  })).toBe(true);
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
});

it("keeps the pending reader position when another input arrives before the band changes", async () => {
  const { scroller, moveDuringBandChange } = await open();
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  scroller.scrollTop -= 4000;
  const chosen = scroller.scrollTop;
  moveDuringBandChange(chosen, null, true);
  expect(scroller.scrollTop).toBe(chosen);
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
});

it("keeps the reader's place when a held short list grows into a windowed one", async () => {
  const { scroller, grow, moveDuringBandChange } = await open(20);
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  grow(300);
  await settle(scroller);
  scroller.scrollTop -= 4000;
  const chosen = scroller.scrollTop;
  moveDuringBandChange(chosen);
  expect(scroller.scrollTop).toBe(chosen);
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
});

it("keeps the reader's place when the first input and new messages arrive together", async () => {
  const { scroller, growWithFirstInput, moveDuringBandChange } = await open(200);
  growWithFirstInput(300);
  await settle(scroller);
  scroller.scrollTop -= 4000;
  const chosen = scroller.scrollTop;
  moveDuringBandChange(chosen);
  expect(scroller.scrollTop).toBe(chosen);
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
});

it("leaves a band-change move before reader input to code", async () => {
  const { scroller, moveDuringBandChange } = await open();
  scroller.scrollTop -= 4000;
  const chosen = scroller.scrollTop;
  moveDuringBandChange(chosen);
  expect(scroller.scrollTop).toBe(chosen - 500);
});

it("does not restore the reader's old place after code scrolls the list", async () => {
  const { scroller, moveDuringBandChange } = await open();
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  scroller.scrollTop -= 400;
  await act(async () => void scroller.dispatchEvent(new Event("scroll")));
  await settle(scroller);
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
  scroller.dispatchEvent(new Event("scrollend"));
  const now = performance.now();
  vi.spyOn(performance, "now").mockReturnValue(now + 10_000);
  scroller.scrollTop -= 4000;
  const chosen = scroller.scrollTop;
  moveDuringBandChange(chosen);
  expect(scroller.scrollTop).toBe(chosen - 500);
});

it("does not overwrite a list-owned jump during a reader's band change", async () => {
  const { scroller, jumpDuringBandChange } = await open();
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  scroller.scrollTop -= 4000;
  const chosen = scroller.scrollTop;
  const writes = vi.spyOn(scroller, "scrollTop", "set");
  expect(jumpDuringBandChange(chosen)).toBeGreaterThan(chosen);
  expect(writes).not.toHaveBeenCalledWith(chosen);
  await settle(scroller);
  expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeLessThanOrEqual(1);
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
});

it("leaves a layout move alone when messages change but the band does not", async () => {
  const { scroller, appendDuringUnchangedBand } = await open();
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  scroller.scrollTop -= 4000;
  await act(async () => void scroller.dispatchEvent(new Event("scroll")));
  await settle(scroller);
  const chosen = scroller.scrollTop;
  const setTop = Object.getOwnPropertyDescriptor(scroller, "scrollTop")!.set!;
  let restoreStack: string | undefined;
  const writes = vi.spyOn(scroller, "scrollTop", "set").mockImplementation((top) => {
    setTop.call(scroller, top);
    if (top === chosen) restoreStack ??= new Error(`scrollTop set to ${chosen}`).stack;
  });
  const drawingBeforeAppend = scroller.hasAttribute("data-ouro-message-list-drawing");
  expect(appendDuringUnchangedBand(chosen)).toBe(chosen - 500);
  expect(writes, `drawingBeforeAppend=${drawingBeforeAppend}\n${restoreStack ?? "restore stack unavailable"}`).not.toHaveBeenCalledWith(chosen);
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
});

it.each([false, true])("probe 6916: a band set but not drawn at the append, committed first: %s", async (commitFirst) => {
  const { scroller, appendDuringUnchangedBand, commitBand } = await open();
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  scroller.scrollTop -= 4000;
  scroller.dispatchEvent(new Event("scroll"));
  if (commitFirst) commitBand();
  const chosen = scroller.scrollTop;
  const writes = vi.spyOn(scroller, "scrollTop", "set");
  expect(appendDuringUnchangedBand(chosen)).toBe(chosen - 500);
  const restored = writes.mock.calls.some(([top]) => top === chosen);
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
  expect(restored).toBe(!commitFirst);
});

it("leaves a layout move alone when a windowed list becomes whole", async () => {
  const { scroller, shrinkDuringBandChange } = await open();
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  scroller.scrollTop = 500;
  await act(async () => void scroller.dispatchEvent(new Event("scroll")));
  await settle(scroller);
  const chosen = scroller.scrollTop;
  const writes = vi.spyOn(scroller, "scrollTop", "set");
  expect(shrinkDuringBandChange(chosen)).toBe(chosen - 500);
  expect(writes).not.toHaveBeenCalledWith(chosen);
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
});

it("leaves a band-change move to native scroll anchoring when an app turns it on", async () => {
  const { scroller, moveDuringBandChange } = await open();
  scroller.style.overflowAnchor = "auto";
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  scroller.scrollTop -= 4000;
  const chosen = scroller.scrollTop;
  moveDuringBandChange(chosen);
  expect(scroller.scrollTop).toBe(chosen - 500);
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
});

it("accepts a browser clamp at the end when the scroll range shrinks during a band change", async () => {
  const { scroller, moveDuringBandChange } = await open();
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  scroller.scrollTop -= 4000;
  const chosen = scroller.scrollTop;
  const writes = vi.spyOn(scroller, "scrollTop", "set");
  const moved = moveDuringBandChange(chosen, "clamp");
  expect(moved.top).toBe(moved.end - 1);
  expect(scroller.scrollTop).toBeLessThan(chosen);
  expect(scroller.scrollTop).toBeGreaterThanOrEqual(scroller.scrollHeight - scroller.clientHeight - 1);
  expect(writes).not.toHaveBeenCalledWith(chosen);
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
});

it("restores a reader's place when layout moves it toward the end instead of clamping it", async () => {
  const { scroller, moveDuringBandChange } = await open();
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  scroller.scrollTop -= 4000;
  const chosen = scroller.scrollTop;
  const moved = moveDuringBandChange(chosen, "advance");
  expect(moved.top).toBe(moved.end);
  expect(moved.top).toBeGreaterThan(chosen);
  expect(scroller.scrollTop).toBe(chosen);
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
});

it("opens another conversation at its end instead of restoring the previous reader's place", async () => {
  const { scroller, switchConversation } = await open();
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  scroller.scrollTop -= 4000;
  await act(async () => void scroller.dispatchEvent(new Event("scroll")));
  await settle(scroller);
  const previous = scroller.scrollTop;
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
  switchConversation(previous);
  await settle(scroller);
  expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeLessThanOrEqual(1);
});

it("does not restore the previous reader's place if another conversation opens before a scroll event", async () => {
  const { scroller, jumpToLatest, switchConversation } = await open();
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  scroller.scrollTop -= 4000;
  await act(async () => void scroller.dispatchEvent(new Event("scroll")));
  await settle(scroller);
  const previous = scroller.scrollTop;
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
  jumpToLatest();
  scroller.scrollTop = previous;
  switchConversation(previous);
  expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeLessThanOrEqual(1);
});

it("keeps the reader's new place after another conversation opens", async () => {
  const { scroller, moveDuringBandChange, switchConversation } = await open();
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  scroller.scrollTop -= 4000;
  await act(async () => void scroller.dispatchEvent(new Event("scroll")));
  await settle(scroller);
  const previous = scroller.scrollTop;
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
  switchConversation(previous);
  await settle(scroller);
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  scroller.scrollTop -= 4000;
  const chosen = scroller.scrollTop;
  moveDuringBandChange(chosen);
  expect(scroller.scrollTop).toBe(chosen);
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
});
