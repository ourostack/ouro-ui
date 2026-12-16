import { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { ReactionBar } from "@/registry/ouro/components/ouro/reaction-bar/reaction-bar";
import type { EmojiCatalogue } from "@/registry/ouro/components/ouro/emoji/emoji";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// ReactionBar's reactions glide when a change moves them, so a count that arrives never makes a neighbour jump or overlap it.

const image = (name: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><title>${name}</title></svg>`)}`;
const catalogue: EmojiCatalogue = {
  categories: [{ id: "all", label: "All", items: ["party", "heart", "laugh", "check"].map((id) => ({ id, name: id, src: image(id) })) }],
};

function Bar() {
  const [list, setList] = useState([{ key: "party", count: 3, mine: true }]);
  return (
    <ReactionBar
      catalogue={catalogue}
      reactions={list}
      quick={["heart", "laugh", "check"]}
      onReact={(key) => setList((current) => [...current, { key, count: 1, mine: true }])}
      onMore={() => {}}
    />
  );
}

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(async () => {
  await commands.emulateMedia({ reducedMotion: "no-preference" });
  await act(async () => root?.unmount());
  host?.remove();
});

async function press(reduced: boolean) {
  await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
  host = document.createElement("div");
  host.style.width = "360px";
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<Bar />));
  const boxes = () => [...host!.querySelectorAll<HTMLElement>('[data-ouro="reaction-bar"] > button')].map((button) => button.getBoundingClientRect());
  const frames: DOMRect[][] = [boxes()];
  const quick = host.querySelector<HTMLElement>('[data-ouro-part="quick"]')!;
  await act(async () => quick.click());
  frames.push(boxes());
  for (let frame = 0; frame < 30; frame++) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    frames.push(boxes());
  }
  return frames;
}

/** The widest a button reaches into the one after it, in any frame. */
const overlap = (frames: DOMRect[][]) => Math.max(...frames.flatMap((boxes) => boxes.slice(1).map((box, index) => boxes[index]!.right - box.left)));
/** The largest step any button's left edge takes between two frames. */
const step = (frames: DOMRect[][]) => Math.max(...frames.slice(1).flatMap((boxes, frame) => boxes.map((box, index) => Math.abs(box.left - frames[frame]![index]!.left))));

describe("ReactionBar glide", () => {
  it("moves the buttons after a quick option that becomes a count by small steps, never over one another", async () => {
    const frames = await press(false);
    expect(overlap(frames)).toBeLessThan(0);
    expect(step(frames)).toBeLessThan(5);
  });

  it("takes the new places at once under reduced motion", async () => {
    const frames = await press(true);
    expect(step(frames)).toBeGreaterThan(8);
    expect(overlap(frames)).toBeLessThan(0);
  });
});
