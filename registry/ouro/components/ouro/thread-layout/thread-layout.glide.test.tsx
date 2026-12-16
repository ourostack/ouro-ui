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

async function open(reduced: boolean) {
  await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
  host = document.createElement("div");
  host.style.width = "900px";
  host.style.height = "300px";
  document.body.append(host);
  root = createRoot(host);
  const draw = (thread: boolean) => root!.render(<ThreadLayout conversation={<p data-test-conversation="">Chat</p>} thread={thread ? <p>Thread</p> : null} />);
  await act(async () => draw(false));
  const width = () => host!.querySelector<HTMLElement>("[data-test-conversation]")!.parentElement!.parentElement!.getBoundingClientRect().width;
  const widths = [width()];
  await act(async () => draw(true));
  widths.push(width());
  for (let frame = 0; frame < 30; frame++) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    widths.push(width());
  }
  return widths;
}

const step = (widths: number[]) => Math.max(...widths.slice(1).map((width, index) => Math.abs(width - widths[index]!)));

describe("ThreadLayout opening", () => {
  it("narrows the conversation over several frames", async () => {
    const widths = await open(false);
    expect(widths.at(-1)!).toBeLessThan(widths[0]! - 300);
    expect(step(widths)).toBeLessThan(250);
  });

  it("narrows the conversation at once under reduced motion", async () => {
    const widths = await open(true);
    expect(step(widths)).toBeGreaterThan(300);
  });
});
