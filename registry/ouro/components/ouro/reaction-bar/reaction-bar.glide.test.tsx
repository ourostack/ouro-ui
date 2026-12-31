import { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { ReactionBar } from "@/registry/ouro/components/ouro/reaction-bar/reaction-bar";
import type { EmojiCatalogue } from "@/registry/ouro/components/ouro/emoji/emoji";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

// ReactionBar's reactions glide when a change moves them, so a count that arrives never makes a neighbour jump or overlap it.

const image = (name: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><title>${name}</title></svg>`)}`;
const catalogue: EmojiCatalogue = {
  categories: [{ id: "all", label: "All", items: ["party", "heart", "laugh", "check", "star"].map((id) => ({ id, name: id, src: image(id) })) }],
};

function Bar({ late = false }: { late?: boolean }) {
  const [list, setList] = useState([{ key: "party", count: 3, mine: true }]);
  return (
    <ReactionBar
      catalogue={catalogue}
      reactions={late ? [...list, { key: "star", count: 1, mine: false }] : list}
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
  await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  const boxes = () => [...host!.querySelectorAll<HTMLElement>('[data-ouro="reaction-bar"] > button')].map((button) => button.getBoundingClientRect());
  const frames: DOMRect[][] = [boxes()];
  const quick = host.querySelector<HTMLElement>('[data-ouro-part="quick"]')!;
  // The glides are held from their start and set to each 60 Hz frame's time, so a slow frame on the machine cannot stretch a step.
  const animate = Element.prototype.animate;
  const spy = vi.spyOn(Element.prototype, "animate").mockImplementation(function (this: Element, ...args) {
    const animation = animate.apply(this, args);
    animation.pause();
    return animation;
  });
  await act(async () => quick.click());
  spy.mockRestore();
  const held = [...host.querySelectorAll<HTMLElement>("[data-glide]")].flatMap(glides);
  for (let frame = 0; frame <= 30; frame++) {
    for (const glide of held) glide.currentTime = (frame * 1000) / 60;
    frames.push(boxes());
  }
  return frames;
}

/** The widest a button reaches into the one after it, in any frame. */
const overlap = (frames: DOMRect[][]) => Math.max(...frames.flatMap((boxes) => boxes.slice(1).map((box, index) => boxes[index]!.right - box.left)));
/** The largest step any button's left edge takes between two frames. */
const step = (frames: DOMRect[][]) => Math.max(...frames.slice(1).flatMap((boxes, frame) => boxes.map((box, index) => Math.abs(box.left - frames[frame]![index]!.left))));

const glides = (button: HTMLElement) =>
  button.getAnimations().filter((animation) => !(animation instanceof CSSTransition) && (animation.effect as KeyframeEffect).getKeyframes().some((frame) => "width" in frame || "translate" in frame));

async function mount(reduced: boolean, style?: Record<string, string>, painted = true) {
  await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
  host = document.createElement("div");
  host.style.width = "360px";
  for (const [name, value] of Object.entries(style ?? {})) host.style.setProperty(name, value);
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<Bar />));
  if (painted) await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  return () => [...host!.querySelectorAll<HTMLElement>('[data-ouro="reaction-bar"] > button')];
}

describe("ReactionBar glide", () => {
  it("animates only the buttons whose width or place changed, on the page's easing token", async () => {
    const buttons = await mount(false, { "--ouro-ease-out": "linear" });
    const count = buttons()[0]!;
    await act(async () => host!.querySelector<HTMLElement>('[data-ouro-part="quick"]')!.click());
    expect(glides(count)).toHaveLength(0);
    const moved = buttons().flatMap(glides);
    expect(moved.length).toBeGreaterThan(0);
    for (const animation of moved) expect(animation.effect!.getTiming().easing).toBe("linear");
  });

  it("starts no animation on a button whose size and place held", async () => {
    const buttons = await mount(false);
    await act(async () => host!.querySelector<HTMLElement>('[data-ouro-part="quick"]')!.click());
    expect(buttons()[0]!.getAnimations().filter((animation) => !(animation instanceof CSSTransition))).toHaveLength(0);
  });

  it("takes a change that comes before the first paint at once, reading no layout to glide from", async () => {
    const hold = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(0);
    try {
      const buttons = await mount(false, { "--ouro-duration-base": "5s" }, false);
      await act(async () => host!.querySelector<HTMLElement>('[data-ouro-part="quick"]')!.click());
      for (const button of buttons()) expect(button.getAnimations().filter((animation) => !(animation instanceof CSSTransition))).toHaveLength(0);
    } finally {
      hold.mockRestore();
    }
  });

  it("lets a reaction that arrives after the first paint take its place, and glides the rest", async () => {
    const buttons = await mount(false, { "--ouro-duration-base": "5s" });
    const before = buttons().length;
    await act(async () => root!.render(<Bar late />));
    expect(buttons()).toHaveLength(before + 1);
    expect(buttons().some((button) => button.dataset.glide === ":star")).toBe(true);
  });

  it("carries a button that wraps to another row across the row's height, from where it was", async () => {
    const buttons = await mount(false, { "--ouro-duration-base": "5s" });
    const before = buttons().map((button) => [button.offsetLeft, button.offsetTop]);
    host!.style.width = "100px";
    await act(async () => root!.render(<Bar />));
    const moved = buttons().flatMap((button, index) => ({ dx: before[index]![0]! - button.offsetLeft, dy: before[index]![1]! - button.offsetTop, button })).filter(({ dy }) => Math.abs(dy) >= 0.5);
    expect(moved.length).toBeGreaterThan(0);
    for (const { dx, dy, button } of moved) {
      const keyframes = button.getAnimations().flatMap((animation) => (animation.effect as KeyframeEffect).getKeyframes()).filter((frame) => "translate" in frame);
      expect(keyframes.map((frame) => frame["translate"])).toEqual([`${dx}px ${dy}px`, "0px"]);
    }
  });

  it("falls back to ease-out when the page defines no easing token", async () => {
    const buttons = await mount(false, { "--ouro-ease-out": " " });
    await act(async () => host!.querySelector<HTMLElement>('[data-ouro-part="quick"]')!.click());
    const moved = buttons().flatMap(glides);
    expect(moved.length).toBeGreaterThan(0);
    expect(moved[0]!.effect!.getTiming().easing).toBe("ease-out");
  });

  it("makes no glide when the duration token is zero", async () => {
    const buttons = await mount(false, { "--ouro-duration-base": "0ms" });
    await act(async () => host!.querySelector<HTMLElement>('[data-ouro-part="quick"]')!.click());
    expect(buttons().flatMap(glides)).toHaveLength(0);
  });

  it("puts a glide still running down when the bar renders again, and leaves other animations alone", async () => {
    const buttons = await mount(false);
    await act(async () => host!.querySelector<HTMLElement>('[data-ouro-part="quick"]')!.click());
    expect(buttons().flatMap(glides).length).toBeGreaterThan(0);
    const foreign = buttons()[0]!.animate([{ opacity: 1 }, { opacity: 0.99 }], { duration: 60_000 });
    await act(async () => root!.render(<Bar />));
    expect(buttons().flatMap(glides)).toHaveLength(0);
    expect(foreign.playState).toBe("running");
  });


  it("moves the buttons after a quick option that becomes a count by small steps, never over one another", async () => {
    const frames = await press(false);
    expect(overlap(frames)).toBeLessThan(0);
    expect(step(frames)).toBeLessThan(5);
  });

  it("takes the new places at once after a key in the bar, so focus is on a button that is where it looks", async () => {
    const buttons = await mount(false, { "--ouro-duration-base": "5s" });
    await act(async () => host!.querySelector<HTMLElement>('[data-ouro-part="quick"]')!.focus());
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => (document.activeElement as HTMLElement).dataset.ouroPart).toBe("reaction");
    expect(buttons().flatMap(glides)).toHaveLength(0);
  });

  it("takes the new places at once when a key removes the reaction that has focus", async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    function Dropping() {
      const [keys, setKeys] = useState(["party", "heart", "laugh"]);
      return <ReactionBar catalogue={catalogue} reactions={keys.map((key) => ({ key, count: 1, mine: true }))} onReact={(key) => setKeys((current) => current.filter((other) => other !== key))} />;
    }
    host = document.createElement("div");
    host.style.setProperty("--ouro-duration-base", "5s");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(<Dropping />));
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    const buttons = () => [...host!.querySelectorAll<HTMLElement>('[data-ouro="reaction-bar"] > button')];
    await act(async () => buttons()[0]!.focus());
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => buttons().length).toBe(2);
    await expect.poll(() => document.activeElement).toBe(buttons()[0]);
    expect(buttons().flatMap(glides)).toHaveLength(0);
  });

  it("still glides for a count that arrives while the person types outside the bar", async () => {
    const buttons = await mount(false, { "--ouro-duration-base": "5s" });
    const field = host!.appendChild(document.createElement("input"));
    await act(async () => field.focus());
    await userEvent.keyboard("a");
    await act(async () => host!.querySelector<HTMLElement>('[data-ouro-part="quick"]')!.click());
    expect(buttons().flatMap(glides).length).toBeGreaterThan(0);
  });

  it("ends a glide still running when a key brings focus into the bar, and lets it run when a press does", async () => {
    const buttons = await mount(false, { "--ouro-duration-base": "5s" });
    const field = document.createElement("input");
    host!.before(field);
    try {
      await act(async () => field.focus());
      await act(async () => host!.querySelector<HTMLElement>('[data-ouro-part="quick"]')!.click());
      const gliding = buttons().flatMap(glides).length;
      expect(gliding).toBeGreaterThan(0);
      document.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse", bubbles: true }));
      await act(async () => buttons()[1]!.focus());
      expect(buttons().flatMap(glides)).toHaveLength(gliding);
      await act(async () => field.focus());
      await pressTab();
      await expect.poll(() => document.activeElement).toBe(buttons()[0]);
      expect(buttons().flatMap(glides)).toHaveLength(0);
    } finally {
      field.remove();
    }
  });

  it("takes the new places at once under reduced motion", async () => {
    const frames = await press(true);
    expect(step(frames)).toBeGreaterThan(8);
    expect(overlap(frames)).toBeLessThan(0);
  });

  it("hands its element to a function ref and to an object ref", async () => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const received: (HTMLDivElement | null)[] = [];
    const object = { current: null as HTMLDivElement | null };
    await act(async () => root!.render(<ReactionBar catalogue={catalogue} reactions={[{ key: "party", count: 1, mine: false }]} ref={(node) => void received.push(node)} />));
    expect(received[0]).toBe(host.querySelector('[data-ouro="reaction-bar"]'));
    await act(async () => root!.render(<ReactionBar catalogue={catalogue} reactions={[{ key: "party", count: 1, mine: false }]} ref={object} />));
    expect(object.current).toBe(host.querySelector('[data-ouro="reaction-bar"]'));
  });

  it("runs a function ref's own cleanup when the bar unmounts", async () => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const log: string[] = [];
    await act(async () => root!.render(<ReactionBar catalogue={catalogue} reactions={[{ key: "party", count: 1, mine: false }]} ref={() => () => void log.push("cleanup")} />));
    await act(async () => root!.render(null));
    expect(log).toEqual(["cleanup"]);
  });
  it("detaches each kind of ref when replaced and when the bar unmounts", async () => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const reactions = [{ key: "party", count: 1, mine: false }];
    const received: (HTMLDivElement | null)[] = [];
    const log: string[] = [];
    const object = { current: null as HTMLDivElement | null };
    const plain = (node: HTMLDivElement | null) => void received.push(node);
    const withCleanup = () => () => void log.push("cleanup");
    await act(async () => root!.render(<ReactionBar catalogue={catalogue} reactions={reactions} ref={plain} />));
    await act(async () => root!.render(<ReactionBar catalogue={catalogue} reactions={reactions} ref={withCleanup} />));
    expect(received.at(-1)).toBeNull();
    await act(async () => root!.render(<ReactionBar catalogue={catalogue} reactions={reactions} ref={object} />));
    expect(log).toEqual(["cleanup"]);
    expect(object.current).not.toBeNull();
    await act(async () => root!.render(null));
    expect(object.current).toBeNull();
  });
});
