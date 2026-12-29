import { createRef } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, type MessageListActions } from "@/registry/ouro/components/ouro/message/message-list";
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
    const now = `${scroller.scrollTop}|${scroller.scrollHeight}|${scroller.querySelectorAll("[data-ouro-message-list-slot]").length}`;
    still = now === last ? still + 1 : 0;
    last = now;
    // The list measures what it drew for a few frames after it opens, so one still read is not rest.
    return still >= 3;
  }).toBe(true);
  const end = scroller.scrollTop;
  await act(async () => {
    scroller.scrollTop = end - 1000;
    scroller.dispatchEvent(new Event("scroll"));
  });
  const jump = () => host.querySelector("button")?.textContent?.includes("Jump to latest") ?? false;
  await expect.poll(jump).toBe(true);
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

const wholeList = (count: number, hasOlder = false, rowHeight = 40.37) => (
  <MessageList label="Conversation" estimatedItemHeight={40} hasOlder={hasOlder} style={{ height: 200, width: 360 }}>
    {Array.from({ length: count }, (_, id) => (
      <Message key={id} id={`m${id}`} role="assistant" name="Ouro" style={{ height: rowHeight, boxSizing: "border-box" }}>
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
  // 9 * 40.25 + 8 * 16 + 32 = 522.25px so rounding up to 523px grows scrollHeight by 1px and needs followEnd immediately.
  flushSync(() => root.render(wholeList(9, false, 40.25)));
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
  const row = host.querySelector<HTMLElement>("#m8")!;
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
  await act(async () => root.render(wholeList(3, false, 40.25)));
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
  flushSync(() => root.render(wholeList(9, true, 40.25)));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
  const height = () => parseFloat(getComputedStyle(content).height);
  const whole = () => Math.abs(height() - Math.round(height())) < 0.01;
  const older = content.firstElementChild as HTMLElement;
  expect(older.hasAttribute("data-ouro-message-list-older-room")).toBe(true);
  expect(whole()).toBe(true);
  expect(older.style.marginTop).not.toBe("");
  expect(content.style.paddingTop).toBe("");
  expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBe(0);

  // Removing hasOlder unmounts the real first box and moves rounding to content paddingTop.
  await act(async () => root.render(wholeList(9, false, 40.25)));
  await expect.poll(async () => {
    await frames();
    return whole() && content.style.paddingTop !== "" && older.style.marginTop === "";
  }).toBe(true);

  // Restoring hasOlder moves rounding back to the real first box and clears paddingTop.
  await act(async () => root.render(wholeList(9, true, 40.25)));
  await expect.poll(async () => {
    await frames();
    const room = content.firstElementChild as HTMLElement;
    return whole() && room.hasAttribute("data-ouro-message-list-older-room") && room.style.marginTop !== "" && content.style.paddingTop === "";
  }).toBe(true);

  // Shrinking below overflow with a real first box clears marginTop to "" rather than leaving "0px".
  await act(async () => root.render(wholeList(2, true, 40.25)));
  await expect.poll(async () => {
    await frames();
    return (content.firstElementChild as HTMLElement).style.marginTop;
  }).toBe("");
});

it("releases keepWhole padding before keyboard reveal scrolls away from the end without an anchor jump", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const actions = createRef<MessageListActions>();
  await act(async () =>
    root.render(
      <MessageList label="Conversation" actionsRef={actions} style={{ height: 200, width: 360 }}>
        <Message key="long" id="long" role="assistant" name="Ouro" style={{ height: 300.25, boxSizing: "border-box" }}>
          Long message
        </Message>
        <Message key="short" id="short" role="user" name="Ana" style={{ height: 40, boxSizing: "border-box" }}>
          Short message
        </Message>
      </MessageList>,
    ),
  );
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
  const long = host.querySelector<HTMLElement>("#long")!;
  const short = host.querySelector<HTMLElement>("#short")!;
  await expect.poll(() => parseFloat(content.style.paddingTop)).toBeGreaterThan(16);
  // Refresh anchors while keepWhole padding is applied so unpinning verifies anchor origins exclude that padding.
  actions.current!.holdPlace();
  await frames();
  short.focus();
  // Revealing the newest message at the end keeps keepWhole padding synchronously (no 1-frame drop) and stays flush with the bottom.
  short.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
  expect(parseFloat(content.style.paddingTop)).toBeGreaterThan(16);
  expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBe(0);

  const revealStartedAt = performance.now();
  await userEvent.keyboard("{ArrowUp}");
  expect(document.activeElement).toBe(long);
  // The reveal and the padding's release land over frames a loaded runner stretches, so wait on the state, not on a frame count.
  const samples: {
    paddingTop: string;
    topOffset: number;
    scrollTop: number;
    distanceFromEnd: number;
    activeElement: string | null;
    elapsedMs: number;
    ready: boolean;
  }[] = [];
  await expect.poll(async () => {
    await frames();
    const topOffset = long.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    const activeElement = document.activeElement as HTMLElement | null;
    const sample = {
      paddingTop: content.style.paddingTop,
      topOffset,
      scrollTop: scroller.scrollTop,
      distanceFromEnd: scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop,
      activeElement: activeElement?.id || activeElement?.tagName.toLowerCase() || null,
      elapsedMs: Math.round(performance.now() - revealStartedAt),
      ready: content.style.paddingTop === "" && Math.abs(topOffset - 8) < 0.5,
    };
    samples.push(sample);
    if (samples.length > 5) samples.shift();
    return sample.ready ? "ready" : JSON.stringify(samples);
  }).toBe("ready");

  // Returning to the end restores keepWhole padding; growing #long above the view while unpinning must hold
  // scrollTop by #long's own +1.5px growth rather than subtracting keepWhole's dropped 0.75px twice.
  scroller.scrollTop = scroller.scrollHeight;
  scroller.dispatchEvent(new Event("scroll"));
  await expect.poll(() => parseFloat(content.style.paddingTop)).toBeGreaterThan(16);
  actions.current!.holdPlace();
  long.style.height = "301.75px";
  scroller.scrollTop = 100;
  scroller.dispatchEvent(new Event("scroll"));
  actions.current!.holdPlace();
  expect(scroller.scrollTop).toBeGreaterThanOrEqual(101);
});

it("keeps the content whole when the computed padding is read in whole pixels, as 1x WebKit on Linux reads it", async () => {
  const native = window.getComputedStyle.bind(window);
  const spy = vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
    const style = native(element, pseudo);
    if (!(element instanceof HTMLElement) || !element.hasAttribute("data-ouro-message-list-content")) return style;
    return new Proxy(style, {
      get: (target, key) => {
        const value = Reflect.get(target, key);
        if (key === "paddingTop") return `${Math.round(parseFloat(value))}px`;
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  });
  try {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    flushSync(() => root.render(wholeList(9, false, 40.25)));
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const height = () => parseFloat(native(content).height);
    const whole = () => Math.abs(height() - Math.round(height())) < 0.01;
    expect(whole()).toBe(true);
    const row = host.querySelector<HTMLElement>("#m8")!;
    for (const size of ["40.75px", "40.5px", "40.25px"]) {
      row.style.height = size;
      await expect.poll(async () => {
        await frames();
        return whole() && row.getBoundingClientRect().height === parseFloat(size);
      }).toBe(true);
    }
  } finally {
    spy.mockRestore();
  }
});

it("does not follow the end for a scroll event that leaves the end by a pixel, so an upward wheel step is not undone", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  flushSync(() => root.render(wholeList(9, false, 40.25)));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  const row = host.querySelector<HTMLElement>("#m8")!;
  row.style.height = "40.75px";
  await frames();
  await frames();
  const target = scroller.scrollHeight - scroller.clientHeight - 1;
  scroller.scrollTop = target;
  // The row's size changes in the same turn, so the rounding changes with this scroll.
  row.style.height = "40.5px";
  scroller.dispatchEvent(new Event("scroll"));
  expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeGreaterThan(0);
});
