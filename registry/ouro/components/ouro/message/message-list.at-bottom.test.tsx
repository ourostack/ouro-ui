import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

const frames = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

async function openAndLeaveEnd() {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () =>
    root.render(
      <MessageList label="Conversation" estimatedItemHeight={40} style={{ height: 400, width: 360 }}>
        {Array.from({ length: 300 }, (_, id) => (
          <Message key={id} id={`m${id}`} role="assistant" name="Ouro" style={{ height: 40, boxSizing: "border-box" }}>
            {`Message ${id}`}
          </Message>
        ))}
      </MessageList>,
    ),
  );
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  let last = "";
  let still = 0;
  await expect.poll(async () => {
    await frames();
    const now = `${scroller.scrollTop}|${scroller.scrollHeight}`;
    still = now === last ? still + 1 : 0;
    last = now;
    // The list measures what it drew for a few frames after it opens, so one still read is not rest.
    return still >= 3;
  }).toBe(true);
  const end = scroller.scrollTop;
  scroller.scrollTop = end - 1000;
  scroller.dispatchEvent(new Event("scroll"));
  await frames();
  await frames();
  const jump = () => host.querySelector("button")?.textContent?.includes("Jump to latest") ?? false;
  expect(jump()).toBe(true);
  return { scroller, end, last: host.querySelector<HTMLElement>("#m299")!, jump };
}

it("counts a list back at the end it was last measured at as at the bottom, though the content has grown past it", async () => {
  const { scroller, end, last, jump } = await openAndLeaveEnd();
  last.style.height = "240px";
  scroller.scrollTop = end;
  flushSync(() => scroller.dispatchEvent(new Event("scroll")));
  expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeGreaterThan(100);
  expect(jump()).toBe(false);
});

it("makes the content of a list that follows its end whole pixels tall, by a fraction above its rows, and lets it go once the reader leaves the end", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () =>
    root.render(
      <MessageList label="Conversation" estimatedItemHeight={40} style={{ height: 400, width: 360 }}>
        {Array.from({ length: 30 }, (_, id) => (
          <Message key={id} id={`m${id}`} role="assistant" name="Ouro" style={{ height: 40.37, boxSizing: "border-box" }}>
            {`Message ${id}`}
          </Message>
        ))}
      </MessageList>,
    ),
  );
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
  const height = () => parseFloat(getComputedStyle(content).height);
  await expect.poll(async () => {
    await frames();
    return Math.abs(height() - Math.round(height())) < 0.01;
  }).toBe(true);
  expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
  expect(parseFloat((content.firstElementChild as HTMLElement).style.marginTop)).toBeGreaterThan(0);
  scroller.scrollTop = 0;
  scroller.dispatchEvent(new Event("scroll"));
  await frames();
  await frames();
  expect((content.firstElementChild as HTMLElement).style.marginTop).toBe("");
});

it("takes the fraction off a row that stops being the list's first, when older-room inserts above it", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const rows = (hasOlder: boolean) => (
    <MessageList label="Conversation" estimatedItemHeight={40} hasOlder={hasOlder} style={{ height: 200, width: 360 }}>
      {Array.from({ length: 30 }, (_, index) => (
        <Message key={index} id={`m${index}`} role="assistant" name="Ouro" style={{ height: 40.37, boxSizing: "border-box" }}>
          {`Message ${index}`}
        </Message>
      ))}
    </MessageList>
  );
  await act(async () => root.render(rows(false)));
  const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
  let old = content.firstElementChild as HTMLElement;
  await expect.poll(async () => {
    await frames();
    old = content.firstElementChild as HTMLElement;
    return old.style.marginTop;
  }).not.toBe("");
  await act(async () => root.render(rows(true)));
  await expect.poll(async () => {
    await frames();
    return content.firstElementChild !== old;
  }).toBe(true);
  expect(old.isConnected).toBe(true);
  await expect.poll(async () => {
    await frames();
    return old.style.marginTop;
  }).toBe("");
});

const wholeList = (count: number, hasOlder = false) => (
  <MessageList label="Conversation" estimatedItemHeight={40} hasOlder={hasOlder} style={{ height: 200, width: 360 }}>
    {Array.from({ length: count }, (_, id) => (
      <Message key={id} id={`m${id}`} role="assistant" name="Ouro" style={{ height: 40.37, boxSizing: "border-box" }}>
        {`Message ${id}`}
      </Message>
    ))}
  </MessageList>
);

it("keeps the content whole when a row's own height changes with no render", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(wholeList(60)));
  const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
  const height = () => parseFloat(getComputedStyle(content).height);
  const whole = () => Math.abs(height() - Math.round(height())) < 0.01;
  await expect.poll(async () => {
    await frames();
    return whole();
  }).toBe(true);
  const row = host.querySelector<HTMLElement>("#m59")!;
  row.style.height = "40.75px";
  await expect.poll(async () => {
    await frames();
    return whole() && row.getBoundingClientRect().height === 40.75;
  }).toBe(true);
});

it("rounds via content paddingTop when the first child is a display:contents slot, follows the end on mount, and clears on unpin or shrink", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  flushSync(() => root.render(wholeList(11)));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
  const first = content.firstElementChild as HTMLElement;
  const height = () => parseFloat(getComputedStyle(content).height);
  const whole = () => Math.abs(height() - Math.round(height())) < 0.01;
  expect(first.hasAttribute("data-ouro-message-list-slot")).toBe(true);
  expect(first.style.marginTop).toBe("");
  expect(whole()).toBe(true);
  expect(parseFloat(content.style.paddingTop)).toBeGreaterThan(16);
  expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBe(0);

  // Updating a row's height with no render recalculates paddingTop from the base padding, keeping content whole.
  const row = host.querySelector<HTMLElement>("#m10")!;
  row.style.height = "40.75px";
  await expect.poll(async () => {
    await frames();
    return whole() && row.getBoundingClientRect().height === 40.75;
  }).toBe(true);

  // Leaving the end clears paddingTop without snapping the reader back to the bottom.
  scroller.scrollTop = 0;
  scroller.dispatchEvent(new Event("scroll"));
  await frames();
  await frames();
  expect(scroller.scrollTop).toBe(0);
  expect(content.style.paddingTop).toBe("");

  // Returning to the end re-applies paddingTop, and shrinking below overflow clears it.
  scroller.scrollTop = scroller.scrollHeight;
  scroller.dispatchEvent(new Event("scroll"));
  await expect.poll(async () => {
    await frames();
    return whole() && content.style.paddingTop !== "";
  }).toBe(true);
  await act(async () => root.render(wholeList(3)));
  await expect.poll(async () => {
    await frames();
    return content.childElementCount;
  }).toBe(3);
  expect(first.isConnected).toBe(true);
  await expect.poll(async () => {
    await frames();
    return content.style.paddingTop;
  }).toBe("");
});

it("switches rounding cleanly between a real first box and a display:contents slot as hasOlder toggles", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(wholeList(11, true)));
  const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
  const height = () => parseFloat(getComputedStyle(content).height);
  const whole = () => Math.abs(height() - Math.round(height())) < 0.01;
  const older = content.firstElementChild as HTMLElement;
  expect(older.hasAttribute("data-ouro-message-list-older-room")).toBe(true);
  await expect.poll(async () => {
    await frames();
    return whole() && older.style.marginTop !== "" && content.style.paddingTop === "";
  }).toBe(true);

  // Removing hasOlder unmounts the real first box and moves rounding to content paddingTop.
  await act(async () => root.render(wholeList(11, false)));
  await expect.poll(async () => {
    await frames();
    return whole() && content.style.paddingTop !== "" && older.style.marginTop === "";
  }).toBe(true);

  // Restoring hasOlder moves rounding back to the real first box and clears paddingTop.
  await act(async () => root.render(wholeList(11, true)));
  await expect.poll(async () => {
    await frames();
    const room = content.firstElementChild as HTMLElement;
    return whole() && room.hasAttribute("data-ouro-message-list-older-room") && room.style.marginTop !== "" && content.style.paddingTop === "";
  }).toBe(true);
});
