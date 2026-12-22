import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { scrollOwed } from "@/registry/ouro/lib/ouro/scroll-thumb";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { audit } from "@/registry/ouro/lib/ouro/testing/axe";

// Its own file, so the find layer's code can be held: the list's import of it waits until the last test releases it. The path
// is relative, which the install leaves as it is, so it names the same module in an app.
const chunk = vi.hoisted(() => {
  const gate: { release: () => void; released: Promise<void> | undefined } = { release: () => {}, released: undefined };
  gate.released = new Promise<void>((resolve) => (gate.release = () => resolve()));
  return gate;
});
vi.mock("./message-list-parts", async (importOriginal) => {
  await chunk.released;
  return importOriginal();
});

const roots: Root[] = [];
const hosts: Element[] = [];
afterEach(async () => {
  vi.useRealTimers();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});
afterAll(() => chunk.release());

function mount(): { root: Root; host: HTMLElement } {
  const host = document.createElement("div");
  host.style.width = "480px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  return { root, host };
}

// The opening scroll settles over animation frames, which a held clock does not stop, so the match is polled for.
function matchInView(host: HTMLElement): boolean {
  const view = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!.getBoundingClientRect();
  const row = [...host.querySelectorAll('[data-ouro="message"]')].find((node) => node.textContent?.includes("Lunch at noon"));
  if (!row) return false;
  const match = row.getBoundingClientRect();
  return match.top >= view.top - 1 && match.bottom <= view.bottom + 1;
}

// Waits on animation frames only: expect.poll waits on setTimeout, which these tests hold.
async function settledAtMatch(host: HTMLElement) {
  for (let frame = 0; frame < 120 && !matchInView(host); frame += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(matchInView(host), where(host)).toBe(true);
}

// Where the match and the view are, so a failure says how far the opening was from the match.
function where(host: HTMLElement): string {
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  const view = scroller.getBoundingClientRect();
  const row = [...host.querySelectorAll('[data-ouro="message"]')].find((node) => node.textContent?.includes("Lunch at noon"));
  const match = row?.getBoundingClientRect();
  return `view ${Math.round(view.top)}-${Math.round(view.bottom)}, match ${match ? `${Math.round(match.top)}-${Math.round(match.bottom)}` : "not drawn"}, scrollTop ${Math.round(scroller.scrollTop)}, rows ${host.querySelectorAll('[data-ouro="message"]').length}, innerHeight ${window.innerHeight}`;
}

// Samples every frame; a frame that shows the messages with the match out of view is the wrong row showing before the jump.
function watchFrames(host: HTMLElement) {
  const wrong: string[] = [];
  let live = true;
  const sample = () => {
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]");
    if (content && getComputedStyle(content).visibility === "visible" && !matchInView(host)) wrong.push("shown away from the match");
  };
  const frame = () => {
    if (!live) return;
    sample();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return { wrong, sample, stop: () => { live = false; } };
}

const chat = (initialAnchor?: string) => (
  <MessageList label="Chat" style={{ height: 240 }} initialAnchor={initialAnchor} find={{ query: "lunch", current: 0 }}>
    {Array.from({ length: 300 }, (_, index) => (
      <Message key={index} id={`m${index}`} variant="chat" role={index % 2 ? "user" : "assistant"} name={index % 2 ? "You" : "Ana"}>
        {index === 12 ? "Lunch at noon?" : `Message ${index}`}
      </Message>
    ))}
  </MessageList>
);

describe("MessageList find, at the list's opening", () => {
  it("never hides the messages of a list opened at initialAnchor while the find's code is held", async () => {
    const { root, host } = mount();
    flushSync(() => root.render(chat("m12")));
    expect(getComputedStyle(host.querySelector("[data-ouro-message-list-content]")!).visibility).toBe("visible");
  });

  it("renders a find with no match without throwing", async () => {
    const { root, host } = mount();
    flushSync(() => root.render(
      <MessageList label="Chat" style={{ height: 240 }} find={{ query: "zzzz", current: 0 }}>
        <Message key="a" id="a" variant="chat" role="user" name="You">Hello</Message>
      </MessageList>,
    ));
    expect(host.querySelector("#a")).not.toBeNull();
  });

  it("opens at a match whose message has no id of its own, found by its slot", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { root, host } = mount();
    try {
      flushSync(() => root.render(
        <MessageList label="Chat" style={{ height: 240 }} find={{ query: "lunch", current: 0 }}>
          {Array.from({ length: 300 }, (_, index) => (
            <Message key={`k${index}`} variant="chat" role={index % 2 ? "user" : "assistant"} name={index % 2 ? "You" : "Ana"}>
              {index === 12 ? "Lunch at noon?" : `Message ${index}`}
            </Message>
          ))}
        </MessageList>,
      ));
      const frames = watchFrames(host);
      await act(async () => vi.advanceTimersByTime(300));
      frames.sample();
      await settledAtMatch(host);
      frames.stop();
      expect(frames.wrong).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens at the match find.current names, not at the first", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { root, host } = mount();
    try {
      flushSync(() => root.render(
        <MessageList label="Chat" style={{ height: 240 }} find={{ query: "lunch", current: 1 }}>
          {Array.from({ length: 300 }, (_, index) => (
            <Message key={`k${index}`} id={`m${index}`} variant="chat" role={index % 2 ? "user" : "assistant"} name={index % 2 ? "You" : "Ana"}>
              {index === 12 ? "Lunch?" : index === 150 ? "Lunch at noon?" : `Message ${index}`}
            </Message>
          ))}
        </MessageList>,
      ));
      await act(async () => vi.advanceTimersByTime(300));
      await settledAtMatch(host);
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens at an id-less match, not at another row whose id equals its key", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { root, host } = mount();
    try {
      flushSync(() => root.render(
        <MessageList label="Chat" style={{ height: 240 }} find={{ query: "lunch", current: 0 }}>
          {Array.from({ length: 300 }, (_, index) => (
            <Message key={`k${index}`} id={index === 250 ? "k12" : undefined} variant="chat" role={index % 2 ? "user" : "assistant"} name={index % 2 ? "You" : "Ana"}>
              {index === 12 ? "Lunch at noon?" : `Message ${index}`}
            </Message>
          ))}
        </MessageList>,
      ));
      const frames = watchFrames(host);
      await act(async () => vi.advanceTimersByTime(300));
      frames.sample();
      await settledAtMatch(host);
      frames.stop();
      expect(frames.wrong).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is a Tab stop while it holds its messages, and hands focus to a message once they show", async () => {
    // Hold the cap's timer so a slow runner cannot let the 300 ms hold expire before focus is checked (#6049).
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { root, host } = mount();
    try {
      flushSync(() => root.render(chat()));
      const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
      const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
      expect(getComputedStyle(content).visibility).toBe("hidden");
      expect(scroller.getAttribute("tabindex")).toBe("0");
      await act(async () => scroller.focus());
      expect(document.activeElement).toBe(scroller);
      await act(async () => vi.advanceTimersByTime(299));
      expect(getComputedStyle(content).visibility).toBe("hidden");
      expect(document.activeElement).toBe(scroller);
      await act(async () => vi.advanceTimersByTime(1));
      expect(getComputedStyle(content).visibility).toBe("visible");
      expect(scroller.hasAttribute("tabindex")).toBe(false);
      expect(content.contains(document.activeElement)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves axe no scrollable region out of keyboard reach while it holds its messages", async () => {
    // The cap's timer is the held clock's, so the hold lasts through the scan, as long as the code is held.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { root, host } = mount();
    try {
      flushSync(() => root.render(chat()));
    } finally {
      vi.useRealTimers();
    }
    const findings = await audit({ include: [host] });
    expect(getComputedStyle(host.querySelector("[data-ouro-message-list-content]")!).visibility).toBe("hidden");
    expect(findings.filter((finding) => finding.rule === "scrollable-region-focusable")).toEqual([]);
  });

  it("hides its messages at first while the find's code is held, and shows them once the cap has passed with the code still held", async () => {
    // Hold the cap's timer across the first animation frame so a slow frame cannot let the 300 ms hold expire early (#6049).
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { root, host } = mount();
    try {
      flushSync(() => root.render(chat()));
      const frames = watchFrames(host);
      const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
      expect(getComputedStyle(content).visibility).toBe("hidden");
      const firstFrame = await new Promise<string>((resolve) => requestAnimationFrame(() => resolve(getComputedStyle(content).visibility)));
      expect(firstFrame).toBe("hidden");
      await act(async () => vi.advanceTimersByTime(299));
      expect(getComputedStyle(content).visibility).toBe("hidden");
      await act(async () => vi.advanceTimersByTime(1));
      expect(getComputedStyle(content).visibility).toBe("visible");
      // It opened at the match's message, so the cap's end shows that message, not the newest.
      frames.sample();
      await settledAtMatch(host);
      frames.stop();
      expect(frames.wrong).toEqual([]);
      // The code is still held: the find has drawn no match, and its scroll is still owed.
      expect(CSS.highlights.get("ouro-find-current")).toBeUndefined();
      expect(host.querySelector("[data-ouro-message-list-scroller]")!.hasAttribute(scrollOwed)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
    // Released, the code comes and the find draws its match, inside the test rather than after it.
    chunk.release();
    await expect.poll(() => CSS.highlights.get("ouro-find-current")?.size).toBe(1);
  });
});
