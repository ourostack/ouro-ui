import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { commands } from "vitest/browser";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import type { MessageList as MessageListType } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Runs in the `touch` project: Chromium as a 390x844 phone with a coarse pointer.

// The mocks name their modules with import(), which an app's install rewrites to its own aliases; a plain string it leaves alone.
const held = vi.hoisted(() => ({ springs: [] as { from: number; velocity?: number | undefined; stop: ReturnType<typeof vi.fn>; rest: () => void }[], ends: [] as ((state: { velocity: number }) => void)[] }));
// The spring never rests here, so it is still running when the next drag begins; the drag's own end is called by hand, with a speed the test names.
vi.mock(import("@/registry/ouro/lib/ouro/spring"), async (original) => {
  const real = await original();
  return {
    ...real,
    spring: (options: Parameters<typeof real.spring>[0]) => {
      const stop = vi.fn(() => ({ value: 5, velocity: 0 }));
      held.springs.push({ from: options.from, velocity: options.velocity, stop, rest: () => options.onRest?.() });
      return { stop, retarget: () => {}, running: true };
    },
  };
});
vi.mock(import("@/registry/ouro/lib/ouro/use-drag"), async (original) => {
  const real = await original();
  return {
    ...real,
    useDrag: (options: Parameters<typeof real.useDrag>[0]) => {
      held.ends.push(options.onEnd as (state: { velocity: number }) => void);
      return real.useDrag(options);
    },
  };
});

// Importing the list starts loading its layer, which imports the two modules mocked above, so it is imported only once a
// test here runs, and the layer awaited: a project that skips every test here would otherwise end and close the page
// while that load still asked for the mocks.
let MessageList: typeof MessageListType;
beforeAll(async () => {
  ({ MessageList } = await import("@/registry/ouro/components/ouro/message/message-list"));
  await import("@/registry/ouro/components/ouro/message/message-parts");
});

const roots: Root[] = [];
const nodes: Element[] = [];
afterEach(async () => {
  await commands.touchStep({ type: "touchEnd" });
  held.springs.length = 0;
  held.ends.length = 0;
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of nodes.splice(0)) node.remove();
});

async function render(dir?: "rtl") {
  const host = document.createElement("div");
  if (dir) host.dir = dir;
  document.body.append(host);
  nodes.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () =>
    root.render(
      <MessageList label="Conversation" style={{ height: 600 }} springy={false}>
        {Array.from({ length: 24 }, (_, index) => (
          <Message key={index} variant="chat" role={index % 2 ? "assistant" : "user"} name="Mara Quill" time={`9:${10 + index} AM`} dateTime={`2026-05-04T09:${10 + index}`}>
            {`Message ${index}`}
          </Message>
        ))}
      </MessageList>,
    ),
  );
  await import("@/registry/ouro/components/ouro/message/message-parts");
  await act(async () => {});
  const bubble = [...host.querySelectorAll<HTMLElement>("[data-ouro-message-content]")].at(-1)!.getBoundingClientRect();
  const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
  return [Math.round(bubble.left + bubble.width / 2), Math.round(bubble.top + bubble.height / 2), content] as const;
}

const fling = async (x: number, y: number, toward: 1 | -1) => {
  await commands.touchStep({ type: "touchStart", x, y });
  for (const dx of [12, 24, 36, 48]) await commands.touchStep({ type: "touchMove", x: x + toward * dx, y });
};

const release = (velocity: number) => held.ends.at(-1)!({ velocity });

describe("MessageList slide to see times, springing back", () => {
  it.each([
    ["left to right", undefined, -1, -0.5],
    ["right to left", "rtl", 1, 0.5],
  ] as const)("springs back with the speed of the release in a %s list, against the way the slide opens", async (_name, dir, toward, expected) => {
    const [x, y] = await render(dir);
    await fling(x, y, toward);
    release(0.5);
    expect(held.springs).toHaveLength(1);
    expect(held.springs[0]!.velocity).toBe(expected);
  });

  it("stops the spring still running when a new drag takes the slide again", async () => {
    const [x, y] = await render();
    await fling(x, y, -1);
    await commands.touchStep({ type: "touchEnd" });
    expect(held.springs.length).toBeGreaterThan(0);
    await fling(x, y, -1);
    expect(held.springs.at(-1)!.stop).toHaveBeenCalled();
  });

  it("holds the slide under a finger that comes down on it as it springs back, and springs back from there when it lifts without a drag", async () => {
    const [x, y] = await render();
    await fling(x, y, -1);
    await commands.touchStep({ type: "touchEnd" });
    const settling = held.springs.at(-1)!;
    await commands.touchStep({ type: "touchStart", x, y });
    expect(settling.stop).toHaveBeenCalled();
    expect(held.springs.at(-1)).toBe(settling);
    await commands.touchStep({ type: "touchEnd" });
    expect(held.springs.at(-1)).not.toBe(settling);
    expect(held.springs.at(-1)).toMatchObject({ from: 5, velocity: 0 });
  });

  it("starts no spring for a tap on a list at rest, nor for one after a caught slide has come to rest", async () => {
    const [x, y] = await render();
    await commands.touchStep({ type: "touchStart", x, y });
    await commands.touchStep({ type: "touchEnd" });
    expect(held.springs).toHaveLength(0);
    await fling(x, y, -1);
    await commands.touchStep({ type: "touchEnd" });
    await commands.touchStep({ type: "touchStart", x, y });
    await commands.touchStep({ type: "touchEnd" });
    const after = held.springs.length;
    await act(async () => held.springs.at(-1)!.rest());
    await commands.touchStep({ type: "touchStart", x, y });
    await commands.touchStep({ type: "touchEnd" });
    expect(held.springs).toHaveLength(after);
  });

  it("stops the spring still running when the list goes away", async () => {
    const [x, y] = await render();
    await fling(x, y, -1);
    await commands.touchStep({ type: "touchEnd" });
    const spring = held.springs.at(-1)!;
    expect(spring.stop).not.toHaveBeenCalled();
    await act(async () => roots.splice(0).forEach((root) => root.unmount()));
    expect(spring.stop).toHaveBeenCalled();
  });

  it("starts no spring for a wheel's slide when the list goes away before the wheel rests", async () => {
    const [x, y, content] = await render();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const scroller = content.closest<HTMLElement>("[data-ouro-message-list-scroller]")!;
      await act(async () => void scroller.dispatchEvent(new WheelEvent("wheel", { deltaX: 40, clientX: x, clientY: y, bubbles: true })));
      expect(getComputedStyle(content).transform).not.toBe("none");
      await act(async () => roots.splice(0).forEach((root) => root.unmount()));
      await act(async () => vi.advanceTimersByTime(1000));
      expect(held.springs).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("takes a new drag over from where the slide is, never snapping it shut first", async () => {
    const [x, y, content] = await render();
    await fling(x, y, -1);
    await commands.touchStep({ type: "touchEnd" });
    const seen: string[] = [];
    const watch = new MutationObserver((records) => void records.forEach((record) => seen.push(record.oldValue ?? "")));
    watch.observe(content, { attributes: true, attributeFilter: ["style"], attributeOldValue: true });
    await fling(x, y, -1);
    watch.disconnect();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.some((style) => style.includes("translateX(0px)"))).toBe(false);
  });
});
