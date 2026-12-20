import { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ReactionBar, type Reaction } from "@/registry/ouro/components/ouro/reaction-bar/reaction-bar";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const nodes: Element[] = [];

// Un-reacting from the last of a reaction takes it out of the counts; it stays in place as a quick reaction, keyed the same,
// with a quick reaction after it that should glide left as its count closes.
function Toggle() {
  const [mine, setMine] = useState(true);
  const reactions: Reaction[] = [{ key: "heart", label: "Heart", emoji: "❤️", count: 2, mine: false }];
  if (mine) reactions.push({ key: "like", label: "Like", emoji: "👍", count: 9, mine: true });
  const quick = [
    { key: "like", label: "Like", emoji: "👍" },
    { key: "party", label: "Party", emoji: "🎉" },
  ];
  return <ReactionBar reactions={reactions} quick={quick} onReact={() => setMine(!mine)} />;
}

function App() {
  const [list, setList] = useState<Reaction[]>([]);
  return <ReactionBar reactions={list} quick={[{ key: "like", label: "Like", emoji: "👍" }]} onReact={() => setList([{ key: "like", label: "Like", emoji: "👍", count: 1, mine: true }])} />;
}

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** The count's running max-width transition, paused so the test reads it at a chosen time. */
function widthEase(count: Element): CSSTransition {
  const eases = count.getAnimations().filter((animation): animation is CSSTransition => animation instanceof CSSTransition && animation.transitionProperty === "max-width");
  expect(eases).toHaveLength(1);
  eases[0]!.pause();
  return eases[0]!;
}

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of nodes.splice(0)) node.remove();
});

describe("ReactionBar count", () => {
  it("opens a count's width over several frames, so the reactions after it glide rather than jump", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<App />));
    // A person's reaction comes after the bar's first paint, which is when counts start to grow in.
    await frame();
    await frame();
    const button = host.querySelector("button")!;
    const before = button.getBoundingClientRect().width;
    await act(async () => button.click());
    // Held at its start and its middle rather than sampled by frame, so a slow frame can't skip past the ease.
    const ease = widthEase(button.querySelector("[data-slot=reaction-bar-count]")!);
    ease.currentTime = 0;
    const start = button.getBoundingClientRect().width;
    // Sample early on the ease-out curve so even fonts with narrow proportional digits still sit mid-glide.
    ease.currentTime = Number(ease.effect!.getTiming().duration) / 5;
    const middle = button.getBoundingClientRect().width;
    ease.finish();
    const settled = button.getBoundingClientRect().width;
    expect(start).toBeLessThan(settled - 1);
    expect(middle).toBeGreaterThan(start);
    expect(middle).toBeLessThan(settled);
    expect(settled).toBeGreaterThan(before);
  });

  it("draws the counts it starts with at full width, with no growth on the first paint", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<ReactionBar reactions={[{ key: "like", label: "Like", emoji: "👍", count: 12, mine: false }]} onReact={() => {}} />));
    const count = host.querySelector<HTMLElement>("[data-slot=reaction-bar-count]")!;
    expect(count.getBoundingClientRect().width).toBeGreaterThan(8);
  });

  it("rests with no slack: a count's max-width equals its box width, for one digit and for two", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () =>
      root.render(
        <ReactionBar
          reactions={[
            { key: "a", label: "A", emoji: "a", count: 7, mine: false },
            { key: "b", label: "B", emoji: "b", count: 12, mine: false },
          ]}
          onReact={() => {}}
        />,
      ),
    );
    for (const count of host.querySelectorAll<HTMLElement>("[data-slot=reaction-bar-count]")) {
      const maxWidth = Number.parseFloat(getComputedStyle(count).maxWidth);
      const width = count.getBoundingClientRect().width;
      expect(Math.abs(maxWidth - width)).toBeLessThanOrEqual(2);
    }
  });

  it("eases a count closed when it goes while the badge stays, so the reactions after it glide left", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<Toggle />));
    await frame();
    await frame();
    const [, like, party] = [...host.querySelectorAll("button")];
    expect(like!.querySelector("[data-slot=reaction-bar-count]")?.textContent).toBe("9");
    expect(party!.querySelector("[data-slot=reaction-bar-count]")).toBeNull();
    const open = party!.getBoundingClientRect().left;
    await act(async () => like!.click());
    expect([...host.querySelectorAll("button")]).toEqual([expect.anything(), like, party]);
    const ease = widthEase(like!.querySelector("[data-slot=reaction-bar-count]")!);
    ease.currentTime = 0;
    const start = party!.getBoundingClientRect().left;
    ease.currentTime = Number(ease.effect!.getTiming().duration) / 2;
    const middle = party!.getBoundingClientRect().left;
    ease.finish();
    const closed = party!.getBoundingClientRect().left;
    expect(closed).toBeLessThan(open - 1);
    expect(start).toBeGreaterThan(closed + 1);
    expect(middle).toBeLessThan(start);
    expect(middle).toBeGreaterThan(closed);
    expect(like!.querySelector("[data-slot=reaction-bar-count]")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("cancels its mount frame when unmounted before the first animation frame runs", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    const root = createRoot(host);
    const queued: number[] = [];
    const origRaf = window.requestAnimationFrame;
    const origCancel = window.cancelAnimationFrame;
    const cancelled: number[] = [];
    window.requestAnimationFrame = () => {
      const id = 4200 + queued.length;
      queued.push(id);
      return id;
    };
    window.cancelAnimationFrame = (id) => {
      cancelled.push(id);
    };
    try {
      await act(async () => root.render(<ReactionBar reactions={[{ key: "like", emoji: "👍", label: "Like", count: 1 }]} onReact={() => {}} />));
      await act(async () => root.unmount());
      expect(queued.length).toBeGreaterThan(0);
      expect(cancelled).toEqual(expect.arrayContaining(queued));
    } finally {
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancel;
    }
  });
});
