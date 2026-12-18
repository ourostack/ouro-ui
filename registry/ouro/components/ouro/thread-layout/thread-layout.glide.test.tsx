import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { ThreadLayout } from "@/registry/ouro/components/ouro/thread-layout/thread-layout";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// An opening thread widens from nothing, so the conversation narrows over the same frames rather than in one.

let root: Root | undefined;
let host: HTMLElement | undefined;
let gaps: number[] = [];
afterEach(async () => {
  await commands.emulateMedia({ reducedMotion: "no-preference" });
  await act(async () => root?.unmount());
  host?.remove();
});

async function open(reduced: boolean, style: Record<string, string> = {}, hostWidth = "900px") {
  await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
  host = document.createElement("div");
  host.style.width = hostWidth;
  for (const [name, value] of Object.entries(style)) host.style.setProperty(name, value);
  host.style.height = "300px";
  document.body.append(host);
  root = createRoot(host);
  const draw = (thread: boolean) => root!.render(<ThreadLayout conversation={<p data-test-conversation="">Chat</p>} thread={thread ? <p>Thread</p> : null} />);
  await act(async () => draw(false));
  const width = () => host!.querySelector<HTMLElement>("[data-test-conversation]")!.parentElement!.parentElement!.getBoundingClientRect().width;
  const widths = [width()];
  const times = [performance.now()];
  await act(async () => draw(true));
  widths.push(width());
  times.push(performance.now());
  for (let frame = 0; frame < 30; frame++) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    widths.push(width());
    times.push(performance.now());
  }
  gaps = times.slice(1).map((time, index) => time - times[index]!);
  return widths;
}

const threadBox = () => host!.querySelector<HTMLElement>("[data-test-conversation]")!.parentElement!.parentElement!.nextElementSibling as HTMLElement;
const glide = () => threadBox().getAnimations().find((animation) => !(animation instanceof CSSTransition))!;

const step = (widths: number[]) => Math.max(...widths.slice(1).map((width, index) => Math.abs(width - widths[index]!)));

// A frame the browser delivered late skips part of the glide, so only the first sample, taken in the same task as the render, and samples a normal frame apart show whether the width stepped.
const onTime = 40;
const framedSteps = (widths: number[]) => widths.slice(1).map((width, index) => ({ step: Math.abs(width - widths[index]!), gap: gaps[index]! })).filter((sample, index) => index === 0 || sample.gap <= onTime);

describe("ThreadLayout opening", () => {
  it("narrows the conversation over several frames", async () => {
    const widths = await open(false);
    expect(widths.at(-1)!).toBeLessThan(widths[0]! - 300);
    const framed = framedSteps(widths);
    expect(framed.filter((sample) => sample.step > 0).length).toBeGreaterThan(2);
    expect(Math.max(...framed.map((sample) => sample.step))).toBeLessThan(250);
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
});
