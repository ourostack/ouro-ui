import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, expect, it } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { holdFrames } from "@/registry/ouro/lib/ouro/testing/frames";

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

async function open() {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const draw = (sent = false) => (
    <MessageList label="Conversation" windowing={false} style={{ height: 300, width: 360 }}>
      {Array.from({ length: 30 }, (_, id) => (
        <Message key={id} role="assistant" name="Ouro">Message {id}</Message>
      ))}
      {sent && <Message key="sent" role="user" name="Ana">Just sent</Message>}
    </MessageList>
  );
  await act(async () => root.render(draw()));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  await expect.poll(() => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeLessThanOrEqual(1);
  return {
    scroller,
    async send() {
      await act(async () => {
        flushSync(() => root.render(draw(true)));
        await Promise.resolve();
      });
    },
  };
}

function down(scroller: HTMLElement, id = 1) {
  scroller.dispatchEvent(new PointerEvent("pointerdown", {
    bubbles: true, pointerType: "mouse", pointerId: id,
    clientX: scroller.getBoundingClientRect().right - 1, clientY: 10,
  }));
}

function up(id = 1) {
  document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse", pointerId: id, clientY: 10 }));
}

function moveUp(scroller: HTMLElement) {
  scroller.scrollTop -= 300;
  scroller.dispatchEvent(new Event("scroll"));
  return scroller.scrollTop;
}

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

it("keeps a held scrollbar in place when the reader sends, then follows the sent message on release", async () => {
  const { scroller, send } = await open();
  const chosen = moveUp(scroller);
  await frame();
  down(scroller);
  const frames = holdFrames();
  await send();
  expect(scroller.scrollTop).toBe(chosen);
  up();
  frames.step();
  frames.step();
  expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeLessThanOrEqual(1);
  frames.release();
});

it("keeps a new scrollbar drag held when the previous release has not finished", async () => {
  const { scroller, send } = await open();
  const frames = holdFrames();
  down(scroller, 1);
  up(1);
  frames.step();
  down(scroller, 2);
  const chosen = moveUp(scroller);
  frames.step();
  await send();
  expect(scroller.scrollTop).toBe(chosen);
  up(2);
  frames.release();
});

it("waits for the latest release when two pointer-up events arrive during a drag", async () => {
  const { scroller, send } = await open();
  down(scroller);
  const chosen = moveUp(scroller);
  await frame();
  const frames = holdFrames();
  up();
  frames.step();
  up();
  frames.step();
  await send();
  expect(scroller.scrollTop).toBe(chosen);
  frames.step();
  expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeLessThanOrEqual(1);
  frames.release();
});

it("releases the held floor after a scrollbar drag away from the end", async () => {
  const { scroller } = await open();
  moveUp(scroller);
  await frame();
  down(scroller);
  const floor = scroller.querySelector<HTMLElement>("[data-ouro-message-list-floor]")!;
  expect(floor.style.display).toBe("block");
  const frames = holdFrames();
  up();
  frames.step();
  frames.step();
  expect(floor.style.display).toBe("");
  frames.release();
});

it.each(["pointerup", "pointercancel"] as const)(
  "ends a scrollbar drag on %s even when its target stops bubbling",
  async (type) => {
    const { scroller, send } = await open();
    moveUp(scroller);
    await frame();
    down(scroller);
    const floor = scroller.querySelector<HTMLElement>("[data-ouro-message-list-floor]")!;
    expect(floor.style.display).toBe("block");
    const frames = holdFrames();
    const target = document.createElement("div");
    document.body.append(target);
    target.addEventListener(type, (event) => event.stopPropagation(), { once: true });
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "mouse", pointerId: 1, clientY: 10 }));
    target.remove();
    frames.step();
    frames.step();
    expect(floor.style.display).toBe("");
    await send();
    expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeLessThanOrEqual(1);
    frames.release();
  },
);

it("holds the current range when a new scrollbar drag begins away from the end", async () => {
  const { scroller } = await open();
  moveUp(scroller);
  await frame();
  down(scroller);
  const frames = holdFrames();
  up();
  frames.step();
  frames.step();
  const floor = scroller.querySelector<HTMLElement>("[data-ouro-message-list-floor]")!;
  expect(floor.style.display).toBe("");
  const height = scroller.scrollHeight;
  const chosen = scroller.scrollTop;
  const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
  const contentHeight = content.offsetHeight;
  down(scroller);
  expect(floor.style.display).toBe("block");
  expect(Number.parseFloat(floor.style.top) + 1).toBeGreaterThanOrEqual(height - 1);
  for (const message of scroller.querySelectorAll<HTMLElement>("[data-ouro=message]")) message.style.display = "none";
  expect(content.offsetHeight).toBeLessThan(contentHeight);
  expect(scroller.scrollHeight).toBeGreaterThanOrEqual(height - 1);
  expect(scroller.scrollTop).toBe(chosen);
  up();
  frames.release();
});

it("holds the released viewport when a message below it grows before the scroll event", async () => {
  const { scroller } = await open();
  moveUp(scroller);
  await frame();
  down(scroller);
  const frames = holdFrames();
  scroller.scrollTop -= 600;
  up();
  frames.step();
  frames.step();
  const messages = [...scroller.querySelectorAll<HTMLElement>("[data-ouro=message]")];
  const view = scroller.getBoundingClientRect();
  const visible = messages.find((message) => message.getBoundingClientRect().top >= view.top)!;
  const below = messages.find((message) => message.getBoundingClientRect().top > view.bottom)!;
  const before = visible.getBoundingClientRect().top;
  below.style.height = `${below.offsetHeight + 100}px`;
  frames.release();
  await frame();
  await expect.poll(() => Math.abs(visible.getBoundingClientRect().top - before)).toBeLessThanOrEqual(1);
});

it("keeps the drag's scroll range while the newly exposed window is still committing", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  let onMount: (() => void) | undefined;
  const draw = (count: number) => (
    <MessageList label="Conversation" estimatedItemHeight={40} style={{ height: 300, width: 360 }}>
      {Array.from({ length: count }, (_, id) => (
        <Message key={id} role="assistant" name="Ouro" ref={(node) => { if (node) onMount?.(); }} style={{ height: 40 }}>
          Message {id}
        </Message>
      ))}
    </MessageList>
  );
  await act(async () => root.render(draw(300)));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  await expect.poll(() => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeLessThanOrEqual(1);
  down(scroller);
  scroller.scrollTop -= 4000;
  const frames = holdFrames();
  up();
  let stepped = false;
  onMount = () => {
    if (stepped) return;
    stepped = true;
    frames.step();
    frames.step();
  };
  flushSync(() => scroller.dispatchEvent(new Event("scroll")));
  expect(stepped).toBe(true);
  onMount = undefined;
  const height = scroller.scrollHeight;
  await act(async () => {
    flushSync(() => root.render(draw(10)));
    await Promise.resolve();
  });
  expect(scroller.scrollHeight).toBeGreaterThanOrEqual(height - 1);
  frames.release();
});
