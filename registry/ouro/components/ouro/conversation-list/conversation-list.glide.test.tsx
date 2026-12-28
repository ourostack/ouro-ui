import { Profiler, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ConversationList, type ConversationListItem } from "@/registry/ouro/components/ouro/conversation-list/conversation-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.cssText = "width: 360px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return { host, rerender: (next: ReactNode) => act(async () => root.render(next)) };
}

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

const list = (item: Partial<ConversationListItem>) => (
  <ConversationList label="Conversations" onSelect={() => {}} items={[{ id: "a", title: "Trail crew", preview: "Meet at eight.", time: "9:41", ...item } as ConversationListItem]} />
);
const slot = (host: Element, part: string) => host.querySelector(`[${part}]`)?.parentElement?.parentElement as HTMLElement | null | undefined;

// Only the events the test dispatches should be able to finish the close.
function manualTransitionEnds(host: HTMLElement) {
  host.style.setProperty("--ouro-duration-base", "0ms");
  host.style.setProperty("--ouro-duration-fast", "0ms");
}

describe("ConversationList end slots", () => {
  it("opens a status a row gains and closes it over a transition before leaving the tree", async () => {
    const { host, rerender } = await render(list({}));
    manualTransitionEnds(host);
    expect(host.querySelector("[data-ouro-conversation-status]")).toBeNull();
    await rerender(list({ status: <span>Flag</span> }));
    const opened = slot(host, "data-ouro-conversation-status")!;
    expect(opened.hasAttribute("data-open")).toBe(true);
    expect(opened.className).toContain("data-open:starting:grid-cols-[minmax(0,0fr)]");
    await rerender(list({}));
    const closing = slot(host, "data-ouro-conversation-status")!;
    expect(closing).toBe(opened);
    expect(closing.hasAttribute("data-open")).toBe(false);
    expect(closing.textContent).toBe("Flag");
    await act(async () => {
      closing.dispatchEvent(new TransitionEvent("transitionend", { propertyName: "grid-template-columns", bubbles: true }));
    });
    expect(host.contains(closing)).toBe(true);
    await act(async () => {
      closing.dispatchEvent(new TransitionEvent("transitionend", { propertyName: "opacity", bubbles: true }));
    });
    expect(host.contains(closing)).toBe(false);
  });

  it("keeps a slot that reopens mid-close, and leaves a slot a child's transition ends in alone", async () => {
    const { host, rerender } = await render(list({ unread: true }));
    manualTransitionEnds(host);
    const dot = slot(host, "data-ouro-conversation-unread")!;
    expect(dot.hasAttribute("data-open")).toBe(true);
    await rerender(list({}));
    await act(async () => {
      dot.firstElementChild!.dispatchEvent(new TransitionEvent("transitionend", { propertyName: "opacity", bubbles: true }));
    });
    expect(host.contains(dot)).toBe(true);
    await rerender(list({ unread: true }));
    await act(async () => {
      dot.dispatchEvent(new TransitionEvent("transitionend", { propertyName: "opacity", bubbles: true }));
    });
    expect(host.contains(dot)).toBe(true);
    expect(dot.hasAttribute("data-open")).toBe(true);
  });

  it("shows what a row starts with at its full width at once, with nothing to open", async () => {
    const { host } = await render(list({ status: <span>Flag</span> }));
    const status = slot(host, "data-ouro-conversation-status")!;
    expect(status.hasAttribute("data-open")).toBe(true);
    expect(status.className).toMatch(/motion-reduce:duration-\(--ouro-duration-fast\) $/);
    expect(status.getAnimations()).toHaveLength(0);
    expect(status.getBoundingClientRect().width).toBeGreaterThan(0);
  });

  it("narrows to nothing as it closes and widens from nothing as it opens, so the title never jumps when it leaves", async () => {
    const title = "A trail crew whose name is far too long to fit on one line of the list";
    const { host, rerender } = await render(list({ title }));
    const titleWidth = () => [...host.querySelectorAll("span")].find((span) => span.childElementCount === 0 && span.textContent === title)!.getBoundingClientRect().width;
    const holdAt = (element: Element, progress: number) => {
      const running = element.getAnimations();
      expect(running.length).toBeGreaterThan(0);
      for (const animation of running) {
        animation.pause();
        animation.currentTime = Number(animation.effect!.getComputedTiming().duration) * progress;
      }
      return element.getBoundingClientRect().width;
    };
    const alone = titleWidth();
    const flag = <span style={{ display: "block", width: 40 }}>Flag</span>;
    await rerender(list({ title, status: flag }));
    const status = slot(host, "data-ouro-conversation-status")!;
    expect(holdAt(status, 0)).toBeLessThan(1);
    expect(Math.abs(titleWidth() - alone)).toBeLessThan(1);
    // React must handle the opening's end before the close starts, or it drops the slot at once. It listens on the root, so wait further out.
    const opened = new Promise<void>((resolve) => {
      const ended = (event: TransitionEvent) => {
        if (event.target !== status || event.propertyName !== "opacity") return;
        document.removeEventListener("transitionend", ended);
        resolve();
      };
      document.addEventListener("transitionend", ended);
    });
    for (const animation of status.getAnimations()) animation.finish();
    await opened;
    expect(status.getBoundingClientRect().width).toBeCloseTo(40, 0);
    await rerender(list({ title }));
    const partWay = holdAt(status, 0.1);
    expect(partWay).toBeGreaterThan(1);
    expect(partWay).toBeLessThan(39);
    expect(holdAt(status, 0.999)).toBeLessThan(1);
    expect(Math.abs(titleWidth() - alone)).toBeLessThan(1);
  });

  it("animates only the opacity under reduced motion, and the width and opacity otherwise", async () => {
    const { host } = await render(list({ status: <span>Flag</span> }));
    const status = slot(host, "data-ouro-conversation-status")!;
    expect(status.className).toContain("motion-reduce:transition-[opacity]");
    expect(getComputedStyle(status).transitionProperty).toContain("grid-template-columns");
  });
});

describe("ConversationList end slot commits", () => {
  it("opens a slot in one commit, with nothing held back for a close that has not come", async () => {
    let commits = 0;
    const counted = (item: Partial<ConversationListItem>) => (
      <Profiler id="list" onRender={() => commits++}>
        {list(item)}
      </Profiler>
    );
    const { rerender } = await render(counted({}));
    commits = 0;
    await rerender(counted({ status: <span>Flag</span> }));
    expect(commits).toBe(1);
  });
});
