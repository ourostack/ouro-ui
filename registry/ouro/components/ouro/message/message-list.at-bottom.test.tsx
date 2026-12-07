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

it("takes the fraction off a row that stops being the list's first, when older rows come in above it", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const rows = (from: number) => (
    <MessageList label="Conversation" estimatedItemHeight={40} style={{ height: 200, width: 360 }}>
      {Array.from({ length: 11 - from }, (_, index) => (
        <Message key={from + index} id={`m${from + index}`} role="assistant" name="Ouro" style={{ height: 40.37, boxSizing: "border-box" }}>
          {`Message ${from + index}`}
        </Message>
      ))}
    </MessageList>
  );
  await act(async () => root.render(rows(1)));
  const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
  let old = content.firstElementChild as HTMLElement;
  await expect.poll(async () => {
    await frames();
    old = content.firstElementChild as HTMLElement;
    return old.style.marginTop;
  }).not.toBe("");
  await act(async () => root.render(rows(0)));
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

const wholeList = (count: number) => (
  <MessageList label="Conversation" estimatedItemHeight={40} style={{ height: 200, width: 360 }}>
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
  await act(async () => root.render(wholeList(10)));
  const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
  const height = () => parseFloat(getComputedStyle(content).height);
  const whole = () => Math.abs(height() - Math.round(height())) < 0.01;
  await expect.poll(async () => {
    await frames();
    return whole();
  }).toBe(true);
  const row = content.lastElementChild!.firstElementChild as HTMLElement;
  row.style.height = "40.81px";
  await expect.poll(async () => {
    await frames();
    return whole() && row.getBoundingClientRect().height === 40.81;
  }).toBe(true);
});

it("ends a list that follows its end on the end of the whole content, in the render that grew it", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(wholeList(10)));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  await expect.poll(async () => {
    await frames();
    return scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 0.5;
  }).toBe(true);
  flushSync(() => root.render(wholeList(11)));
  expect(Math.abs(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop)).toBeLessThan(0.01);
});
