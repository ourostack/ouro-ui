import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { ThreadLayout } from "@/registry/ouro/components/ouro/thread-layout/thread-layout";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// An opening thread widens from nothing, so the conversation narrows over the same frames rather than in one.

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(async () => {
  await commands.emulateMedia({ reducedMotion: "no-preference" });
  await act(async () => root?.unmount());
  host?.remove();
});

const conversationWidth = () => host!.querySelector<HTMLElement>("[data-test-conversation]")!.parentElement!.parentElement!.getBoundingClientRect().width;

async function open(reduced: boolean, style: Record<string, string> = {}, hostWidth = "900px", pauseAtOpen = false) {
  await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
  host = document.createElement("div");
  host.style.width = hostWidth;
  for (const [name, value] of Object.entries(style)) host.style.setProperty(name, value);
  host.style.height = "300px";
  document.body.append(host);
  root = createRoot(host);
  const draw = (thread: boolean) => root!.render(<ThreadLayout conversation={<p data-test-conversation="">Chat</p>} thread={thread ? <p>Thread</p> : null} />);
  await act(async () => draw(false));
  const width = conversationWidth;
  const widths = [width()];
  await act(async () => draw(true));
  widths.push(width());
  if (pauseAtOpen) {
    glide().pause();
    glide().currentTime = 0;
    return widths;
  }
  for (let frame = 0; frame < 30; frame++) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    widths.push(width());
  }
  return widths;
}

const threadBox = () => host!.querySelector<HTMLElement>("[data-test-conversation]")!.parentElement!.parentElement!.nextElementSibling as HTMLElement;
const glide = () => threadBox().getAnimations().find((animation) => !(animation instanceof CSSTransition))!;

const step = (widths: number[]) => Math.max(...widths.slice(1).map((width, index) => Math.abs(width - widths[index]!)));

// The glide is paused and set to chosen points on its own timeline, so a late frame cannot skip part of it: every pair is a progress and the width the conversation had there.
const points = Array.from({ length: 21 }, (_, index) => index / 20);
const content = () => host!.querySelector<HTMLElement>("[data-test-conversation]")!.parentElement!;
const gapGlides = () => content().getAnimations().filter((animation) => !(animation instanceof CSSTransition));
const widthAt = (fractions: number[], animation = glide()) => {
  const duration = Number(animation.effect!.getTiming().duration);
  return fractions.map((fraction) => {
    animation.currentTime = fraction * duration;
    for (const gap of gapGlides()) {
      gap.pause();
      gap.currentTime = fraction * duration;
    }
    return { fraction, width: conversationWidth() };
  });
};
const largestStep = (pairs: { fraction: number; width: number }[]) => Math.max(...pairs.slice(1).map((pair, index) => Math.abs(pair.width - pairs[index]!.width)));
const describePairs = (pairs: { fraction: number; width: number }[]) => pairs.map((pair) => `${pair.fraction}:${pair.width}`).join(" ");

describe("ThreadLayout opening", () => {
  it("narrows the conversation by under 250px between every twentieth of the glide, from the width before opening to the width after it settles", async () => {
    const before = (await open(false, { "--ouro-duration-base": "5s" }, "900px", true))[0]!;
    const animation = glide();
    const pairs = widthAt(points, animation);
    animation.finish();
    const settled = conversationWidth();
    const edges = [{ fraction: -1, width: before }, ...pairs, { fraction: 2, width: settled }];
    expect(pairs[0]!.width, describePairs(edges)).toBeGreaterThan(pairs.at(-1)!.width + 300);
    expect(largestStep(edges), describePairs(edges)).toBeLessThan(250);
  });

  it("reads a real jump as one: the first and last edges alone are further apart than 250px", async () => {
    await open(false, { "--ouro-duration-base": "5s" }, "900px", true);
    const pairs = widthAt([0, 1]);
    expect(largestStep(pairs), describePairs(pairs)).toBeGreaterThan(250);
  });

  it("finishes the glide on its own at the default duration, ending on the settled width", async () => {
    const before = (await open(false, {}, "900px", true))[0]!;
    const animation = glide();
    animation.play();
    await animation.finished;
    const settled = conversationWidth();
    expect(settled).toBeLessThan(before - 300);
    expect(animation.playState).toBe("finished");
  });

  it("reads one large step among small ones as a jump, whatever the time between frames", () => {
    const steady = [900, 899, 898, 897, 580, 579, 578].map((width, index) => ({ fraction: index / 6, width }));
    expect(largestStep(steady)).toBeGreaterThan(250);
  });

  it("narrows the conversation at once under reduced motion", async () => {
    const widths = await open(true);
    expect(step(widths)).toBeGreaterThan(300);
  });

  it("widens the thread from nothing over the duration token, in seconds or milliseconds, on the easing token", async () => {
    await open(false, { "--ouro-duration-base": "5s", "--ouro-ease-out": "linear" });
    expect(glide().effect!.getTiming()).toMatchObject({ duration: 5000, easing: "linear" });
    const [from, to] = (glide().effect as KeyframeEffect).getKeyframes();
    expect(from!.maxWidth).toBe("0px");
    expect([from!.overflow, to!.overflow]).toEqual(["hidden", "hidden"]);
    glide().cancel();
    expect(to!.maxWidth).toBe(`${threadBox().offsetWidth}px`);
    await act(async () => root!.unmount());
    host!.remove();
    await open(false, { "--ouro-duration-base": "20000ms" });
    expect(glide().effect!.getTiming().duration).toBe(20000);
  });

  it("falls back to ease-out when the page defines no easing token", async () => {
    await open(false, { "--ouro-duration-base": "5s", "--ouro-ease-out": " " });
    expect(glide().effect!.getTiming().easing).toBe("ease-out");
  });

  it("makes no glide for a zero or unreadable duration token", async () => {
    await open(false, { "--ouro-duration-base": "0ms" });
    expect(threadBox().getAnimations().filter((animation) => !(animation instanceof CSSTransition))).toHaveLength(0);
    await act(async () => root!.unmount());
    host!.remove();
    await open(false, { "--ouro-duration-base": " " });
    expect(threadBox().getAnimations().filter((animation) => !(animation instanceof CSSTransition))).toHaveLength(0);
  });

  it("makes no glide when the thread takes the whole box", async () => {
    await open(false, { "--ouro-duration-base": "5s" }, "320px");
    expect(threadBox().offsetWidth).toBe(host!.offsetWidth);
    expect(threadBox().getAnimations().filter((animation) => !(animation instanceof CSSTransition))).toHaveLength(0);
  });

  it("glides the gap beside the thread over the thread's own timing, ending on the gap the thread leaves", async () => {
    await open(false, { "--ouro-duration-base": "5s", "--ouro-ease-out": "linear" }, "900px", true);
    expect(gapGlides()).toHaveLength(1);
    const [from, to] = (gapGlides()[0]!.effect as KeyframeEffect).getKeyframes();
    expect(gapGlides()[0]!.effect!.getTiming()).toMatchObject({ duration: 5000, easing: "linear" });
    expect(from!.paddingInlineEnd).toBe("0px");
    expect(to!.paddingInlineEnd).toBe("20px");
    widthAt([0]);
    const start = content().getBoundingClientRect();
    expect(parseFloat(getComputedStyle(content()).paddingInlineEnd)).toBe(0);
    expect(start.right - parseFloat(getComputedStyle(content()).paddingInlineEnd)).toBeCloseTo(threadBox().getBoundingClientRect().left, 0);
    widthAt([1]);
    expect(parseFloat(getComputedStyle(content()).paddingInlineEnd)).toBe(20);
    expect(content().getBoundingClientRect().right - 20).toBeCloseTo(threadBox().getBoundingClientRect().left - 20, 0);
  });

  it("holds the gap on the side the thread is on in a right-to-left page", async () => {
    await open(false, { "--ouro-duration-base": "5s", direction: "rtl" }, "900px", true);
    widthAt([1]);
    const style = getComputedStyle(content());
    expect(parseFloat(style.paddingRight)).toBe(0);
    expect(parseFloat(style.paddingLeft)).toBe(20);
  });

  it("makes no gap glide under reduced motion, and the gap is there at once", async () => {
    await open(true);
    expect(gapGlides()).toHaveLength(0);
    expect(parseFloat(getComputedStyle(content()).paddingInlineEnd)).toBe(20);
  });

  it("makes no gap glide when the thread takes the whole box, which hides the conversation", async () => {
    await open(false, { "--ouro-duration-base": "5s" }, "320px");
    expect(gapGlides()).toHaveLength(0);
    expect(parseFloat(getComputedStyle(content()).paddingInlineEnd)).toBe(0);
  });
});
