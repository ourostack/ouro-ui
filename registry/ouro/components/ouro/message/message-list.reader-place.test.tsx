import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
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

async function open() {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const findScroller = () => host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  let target: number | null = null;
  let shifted = false;
  const ref = (node: HTMLElement | null) => {
    if (node === null && target !== null && !shifted) {
      shifted = true;
      findScroller().scrollTop = target - 500;
    }
  };
  await act(async () => root.render(
    <MessageList label="Conversation" estimatedItemHeight={40} style={{ height: 400, width: 360 }}>
      {Array.from({ length: 300 }, (_, id) => (
        <Message key={id} id={`m${id}`} ref={ref} role="assistant" name="Ouro" style={{ height: 40, boxSizing: "border-box" }}>
          {`Message ${id}`}
        </Message>
      ))}
    </MessageList>,
  ));
  const scroller = findScroller();
  await settle(scroller);
  return {
    scroller,
    moveDuringBandChange(top: number) {
      target = top;
      flushSync(() => scroller.dispatchEvent(new Event("scroll")));
      expect(shifted).toBe(true);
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
