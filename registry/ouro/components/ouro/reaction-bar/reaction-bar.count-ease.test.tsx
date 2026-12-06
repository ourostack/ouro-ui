import { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ReactionBar, type Reaction } from "@/registry/ouro/components/ouro/reaction-bar/reaction-bar";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const nodes: Element[] = [];

function Toggle() {
  const [mine, setMine] = useState(true);
  const reactions: Reaction[] = [
    mine ? { key: "like", label: "Like", emoji: "👍", count: 9, mine: true } : { key: "like", label: "Like", emoji: "👍", count: 0 },
    { key: "heart", label: "Heart", emoji: "❤️", count: 2, mine: false },
  ];
  return <ReactionBar reactions={reactions} onReact={() => setMine(!mine)} />;
}

function App() {
  const [list, setList] = useState<Reaction[]>([]);
  return <ReactionBar reactions={list} quick={[{ key: "like", label: "Like", emoji: "👍" }]} onReact={() => setList([{ key: "like", label: "Like", emoji: "👍", count: 1, mine: true }])} />;
}

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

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
    const button = host.querySelector("button")!;
    const before = button.getBoundingClientRect().width;
    await act(async () => button.click());
    const widths: number[] = [];
    for (let index = 0; index < 4; index += 1) {
      widths.push(button.getBoundingClientRect().width);
      await frame();
    }
    await expect.poll(() => button.getBoundingClientRect().width).toBeGreaterThan(before);
    const settled = button.getBoundingClientRect().width;
    expect(widths[0]).toBeLessThan(settled - 1);
    expect(widths.some((width) => width > before && width < settled)).toBe(true);
    expect(getComputedStyle(button.querySelector("[data-ouro-part=count]")!).transitionProperty).toContain("max-width");
  });

  it("draws the counts it starts with at full width, with no growth on the first paint", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<ReactionBar reactions={[{ key: "like", label: "Like", emoji: "👍", count: 12, mine: false }]} onReact={() => {}} />));
    const count = host.querySelector<HTMLElement>("[data-ouro-part=count]")!;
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
    for (const count of host.querySelectorAll<HTMLElement>("[data-ouro-part=count]")) {
      expect(Number.parseFloat(getComputedStyle(count).maxWidth)).toBeCloseTo(count.getBoundingClientRect().width, 0);
    }
  });

  it("eases a count closed when it goes while the badge stays, so the reactions after it glide left", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<Toggle />));
    const [like, heart] = [...host.querySelectorAll("button")];
    const open = heart!.getBoundingClientRect().left;
    await act(async () => like!.click());
    const lefts: number[] = [];
    for (let index = 0; index < 4; index += 1) {
      lefts.push(heart!.getBoundingClientRect().left);
      await frame();
    }
    await expect.poll(() => heart!.getBoundingClientRect().left).toBeLessThan(open - 1);
    const closed = heart!.getBoundingClientRect().left;
    expect(lefts[0]).toBeGreaterThan(closed + 1);
    expect(lefts.some((left) => left < open && left > closed)).toBe(true);
    expect(like!.querySelector("[data-ouro-part=count]")?.getAttribute("aria-hidden")).toBe("true");
  });
});
