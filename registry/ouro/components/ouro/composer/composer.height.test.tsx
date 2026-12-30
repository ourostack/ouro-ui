import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Composer, type ComposerMove } from "@/registry/ouro/components/ouro/composer/composer";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchLayoutReads } from "@/registry/ouro/lib/ouro/testing/layout-reads";
import { expectMotion, expectNoMotion, parseDuration } from "@/registry/ouro/lib/ouro/testing/motion";

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.cssText = "width:480px;padding:24px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const frame = host.querySelector<HTMLElement>("[data-ouro-composer-frame]")!;
  const textarea = host.querySelector<HTMLTextAreaElement>("textarea")!;
  return { host, frame, textarea, send: host.querySelector<HTMLButtonElement>('[data-ouro-part="send"]')! };
}

/**
 * The next height easing that starts on the frame, held where it starts. A MutationObserver's callback runs right after
 * the frame is marked growing, before any frame is drawn, and reading the animations there starts the transition, so it is
 * caught on any runner, however slow, before it can finish.
 */
function nextEasing(frame: HTMLElement, except?: Animation): Promise<CSSTransition> {
  return new Promise((resolve) => {
    const watch = new MutationObserver(() => {
      if (!frame.hasAttribute("data-growing")) return;
      const transition = frame.getAnimations().find((animation): animation is CSSTransition => animation !== except && animation instanceof CSSTransition && animation.transitionProperty === "height");
      if (!transition) return;
      watch.disconnect();
      transition.pause();
      resolve(transition);
    });
    watch.observe(frame, { attributes: true, attributeFilter: ["data-growing"] });
  });
}

/** While it eases the frame shows its foot, the send button in it, and none of its words past its top edge: what it doesn't show, or "". */
function hiddenWhileEasing(frame: HTMLElement): string {
  const box = frame.getBoundingClientRect();
  const send = frame.querySelector('[data-ouro-part="send"]')!.getBoundingClientRect();
  const above = document.elementFromPoint(box.left + box.width / 2, box.top - 2);
  const problems = [
    send.bottom > box.bottom + 0.5 && `the send button's bottom ${send.bottom.toFixed(1)} is below the frame's ${box.bottom.toFixed(1)}`,
    above !== null && frame.contains(above) && `${above.tagName.toLowerCase()}[data-slot=${above.getAttribute("data-slot")}] shows above the frame's top ${box.top.toFixed(1)}`,
  ];
  return problems.filter(Boolean).join("; ");
}

/**
 * Runs `change`, then holds the easing it starts at a quarter, a half and three quarters of its run and reads the frame's
 * height at each, and at the end. Holding the transition reads it the same on any runner, however few frames it draws.
 */
async function sampled(frame: HTMLElement, change: () => Promise<void>) {
  const first = frame.getBoundingClientRect().height;
  const easing = nextEasing(frame);
  await change();
  const transition = await easing;
  const duration = Number(transition.effect!.getComputedTiming().duration);
  const heights = [first];
  for (const share of [0.25, 0.5, 0.75]) {
    transition.currentTime = duration * share;
    heights.push(frame.getBoundingClientRect().height);
    expect(hiddenWhileEasing(frame), `at ${share} of the easing`).toBe("");
  }
  transition.finish();
  await expect.poll(() => frame.hasAttribute("data-growing")).toBe(false);
  // Settled, the frame keeps no transition of its own, so a width change or an expand that follows lands at once.
  expect(frame.style.transition).toBe("");
  heights.push(frame.getBoundingClientRect().height);
  return heights;
}

describe("Composer height", () => {
  it("eases the frame's height to a new line, and takes it at once with reduced motion", async () => {
    const { frame, textarea } = await render(<Composer label="Reply" defaultValue="First line" onSend={() => {}} />);
    const base = parseDuration(getComputedStyle(document.documentElement).getPropertyValue("--ouro-duration-base"));
    try {
      for (const reduced of [false, true]) {
        await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
        // Checked the moment the frame takes the state: with reduced motion it lasts a single frame.
        const checked = new Promise<void>((resolve, reject) => {
          const watch = new MutationObserver(() => {
            if (!frame.hasAttribute("data-growing")) return;
            watch.disconnect();
            const check = reduced
              ? expectNoMotion(frame, { stem: "composer", state: "data-growing", reduced })
              : expectMotion(frame, { stem: "composer", state: "data-growing", properties: { height: base }, reduced });
            check.then(resolve, reject);
          });
          watch.observe(frame, { attributes: true, attributeFilter: ["data-growing"] });
        });
        await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
        await checked;
        await expect.poll(() => frame.hasAttribute("data-growing")).toBe(false);
        expect(frame.style.overflow).toBe("");
        expect(frame.style.justifyContent).toBe("");
      }
    } finally {
      await commands.emulateMedia({ reducedMotion: "no-preference" });
    }
  });

  it("keeps an easing that ends between two frames finished, rather than cancelled, as a late last frame under load reads it", async () => {
    const { frame, textarea } = await render(<Composer label="Reply" defaultValue="First line" onSend={() => {}} />);
    const base = parseDuration(getComputedStyle(document.documentElement).getPropertyValue("--ouro-duration-base"));
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    // Watched from the moment the frame takes the state, before the easing below is held.
    const checked = new Promise<void>((resolve, reject) => {
      const watch = new MutationObserver(() => {
        if (!frame.hasAttribute("data-growing")) return;
        watch.disconnect();
        expectMotion(frame, { stem: "composer", state: "data-growing", properties: { height: base }, reduced: false }).then(resolve, reject);
      });
      watch.observe(frame, { attributes: true, attributeFilter: ["data-growing"] });
    });
    const caught = nextEasing(frame);
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    const easing = await caught;
    // The last frame read before the end comes at 80% of the easing, and the next one only after it has ended, as on a loaded runner.
    easing.currentTime = Number(easing.effect!.getComputedTiming().duration) * 0.8;
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    easing.finish();
    await checked;
    await expect.poll(() => frame.hasAttribute("data-growing")).toBe(false);
    // Read once its styles have gone: the browser let it go as finished.
    expect(easing.playState).toBe("finished");
    expect(frame.style.height).toBe("");
    expect(frame.style.overflow).toBe("");
  });

  it.each([false, true])("grows one way from the old height to the new one over several frames as a line comes, and shrinks the same way as a send clears it (quoting: %s)", async (quoting) => {
    const quote = quoting ? { author: "Ana", excerpt: "Thanks", onRemove: () => {} } : undefined;
    const { frame, textarea } = await render(<Composer label="Reply" quote={quote} onSend={() => {}} />);
    const oneLine = frame.getBoundingClientRect().height;
    await userEvent.click(textarea);
    await userEvent.keyboard("One");
    // An empty Send is a different element from a ready one, so it is found when it is pressed.
    const send = () => frame.querySelector<HTMLElement>('[data-ouro-part="send"]')!;
    // The two new lines come in one input, so one easing runs: a line that comes while one eases starts another, which the interruption test covers.
    for (const [change, grows] of [[() => userEvent.fill(textarea, "One\nTwo\nThree"), true], [() => userEvent.click(send()), false]] as const) {
      const heights = await sampled(frame, async () => void (await change()));
      const first = heights[0]!;
      const last = heights.at(-1)!;
      expect(Math.abs(last - first)).toBeGreaterThan(30);
      // At least two frames between the ends: it moved, rather than jumping to its new height.
      expect(heights.filter((height) => Math.abs(height - first) > 0.5 && Math.abs(height - last) > 0.5).length, heights.map((h) => h.toFixed(1)).join(" ")).toBeGreaterThanOrEqual(2);
      heights.slice(1).forEach((height, index) => expect(grows ? height - heights[index]! : heights[index]! - height, heights.map((h) => h.toFixed(1)).join(" ")).toBeGreaterThanOrEqual(-0.5));
    }
    expect(frame.getBoundingClientRect().height).toBeCloseTo(oneLine, 0);
    expect(document.activeElement).toBe(textarea);
  });

  /** Runs `change`, and gives back every value `data-growing` took on the frame while it ran, and a frame after. */
  async function growings(frame: HTMLElement, change: () => Promise<void>) {
    const values: string[] = [];
    const watch = new MutationObserver(() => {
      const value = frame.getAttribute("data-growing");
      if (value !== null) values.push(value);
    });
    watch.observe(frame, { attributes: true, attributeFilter: ["data-growing"] });
    await change();
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    await expect.poll(() => frame.hasAttribute("data-growing")).toBe(false);
    watch.disconnect();
    return values;
  }

  it("takes a line that comes while it eases on from where the easing has it, and a keystroke that adds no line leaves it easing", async () => {
    const { frame, textarea } = await render(<Composer label="Reply" defaultValue="One" onSend={() => {}} />);
    await userEvent.click(textarea);
    const caught = nextEasing(frame);
    await userEvent.keyboard("{End}{Shift>}{Enter}{/Shift}Two");
    const firstEasing = await caught;
    firstEasing.currentTime = Number(firstEasing.effect!.getComputedTiming().duration) / 2;
    const midway = frame.getBoundingClientRect().height;
    await userEvent.keyboard("x");
    expect(frame.hasAttribute("data-growing")).toBe(true);
    expect(firstEasing.playState).toBe("paused");
    const following = nextEasing(frame, firstEasing);
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}Three");
    const next = await following;
    next.currentTime = 0;
    expect(frame.getBoundingClientRect().height).toBeCloseTo(midway, 0);
    // It eases to the height the three lines take, not to where the first easing had it.
    const target = parseFloat(frame.style.height);
    next.finish();
    await expect.poll(() => frame.hasAttribute("data-growing")).toBe(false);
    expect(frame.style.height).toBe("");
    expect(frame.getBoundingClientRect().height).toBeGreaterThan(midway + 20);
    expect(frame.getBoundingClientRect().height).toBeCloseTo(target, 0);
  });

  it("eases nothing when a line goes again before its easing has moved the frame", async () => {
    const { frame, textarea } = await render(<Composer label="Reply" defaultValue="One" onSend={() => {}} />);
    const oneLine = frame.getBoundingClientRect().height;
    await userEvent.click(textarea);
    const caught = nextEasing(frame);
    await userEvent.keyboard("{End}{Shift>}{Enter}{/Shift}");
    const first = await caught;
    first.currentTime = 0;
    expect(frame.getBoundingClientRect().height).toBeCloseTo(oneLine, 0);
    // The line goes while the frame still stands at one line: it is already where the text is, so nothing eases.
    await userEvent.keyboard("{Backspace}");
    await expect.poll(() => frame.hasAttribute("data-growing")).toBe(false);
    expect(frame.style.height).toBe("");
    expect(frame.getAnimations().filter((animation) => animation instanceof CSSTransition && animation.playState === "running")).toEqual([]);
    expect(frame.getBoundingClientRect().height).toBeCloseTo(oneLine, 0);
  });

  it("says which way it eases: grow for a line that comes, shrink for one that goes", async () => {
    const { frame, textarea } = await render(<Composer label="Reply" defaultValue="One" onSend={() => {}} />);
    textarea.focus();
    textarea.setSelectionRange(3, 3);
    expect(await growings(frame, () => userEvent.keyboard("{Shift>}{Enter}{/Shift}"))).toContain("grow");
    expect(await growings(frame, () => userEvent.keyboard("{Backspace}"))).toEqual(["shrink"]);
  });

  it("takes a new height at once when the width changes, when it expands, and from the resize edge's keys", async () => {
    const { host, frame, textarea } = await render(<Composer label="Reply" resizable defaultExpanded={false} defaultValue={"A sentence long enough to wrap onto a second line once the box is narrow"} onSend={() => {}} />);
    // The box has been on screen a few frames, as it has by the time a window is resized.
    for (let i = 0; i < 3; i++) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    expect(await growings(frame, async () => void (host.style.width = "260px"))).toEqual([]);
    expect(await growings(frame, () => userEvent.click(host.querySelector<HTMLElement>('[data-ouro-part="expand"]')!))).toEqual([]);
    await expect.poll(() => frame.hasAttribute("data-ouro-moving")).toBe(false);
    expect(await growings(frame, () => userEvent.click(host.querySelector<HTMLElement>('[data-ouro-part="expand"]')!))).toEqual([]);
    await expect.poll(() => frame.hasAttribute("data-ouro-moving")).toBe(false);
    host.querySelector<HTMLElement>('[data-ouro-part="resize-edge"]')!.focus();
    expect(await growings(frame, () => userEvent.keyboard("{ArrowUp}"))).toEqual([]);
    expect(textarea.isConnected).toBe(true);
  });

  it("takes the resize edge's new height at once even when focus leaves the edge before the next frame", async () => {
    const { host, frame, textarea } = await render(<Composer label="Reply" resizable defaultValue="One" onSend={() => {}} />);
    // The text has been measured once, so a new line would ease.
    for (let i = 0; i < 2; i++) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const edge = host.querySelector<HTMLElement>('[data-ouro-part="resize-edge"]')!;
    const before = frame.getBoundingClientRect().height;
    // The key and the move of focus come in one task, before the box is drawn and its new size reported, as an app's own
    // key handler can, or a test that moves on as soon as the key is sent.
    expect(
      await growings(frame, async () => {
        edge.focus();
        edge.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
        textarea.focus();
      }),
    ).toEqual([]);
    expect(frame.getBoundingClientRect().height - before).toBeCloseTo(parseFloat(getComputedStyle(textarea).lineHeight), 0);
  });

  it("stops a line's easing when the box expands, so the move goes to the expanded box's own height", async () => {
    const { host, frame, textarea } = await render(<Composer label="Reply" defaultExpanded={false} defaultValue={"One\nTwo"} onSend={() => {}} />);
    const moves: ComposerMove[] = [];
    host.addEventListener("ouro-composer-move", (event) => moves.push((event as CustomEvent<ComposerMove>).detail));
    let measured = false;
    const observer = new ResizeObserver(() => { measured = true; });
    observer.observe(textarea);
    try {
      await expect.poll(() => measured).toBe(true);
    } finally {
      observer.disconnect();
    }
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    const width = textarea.getBoundingClientRect().width;
    // The first newline changes the text's width, so start multiline and hold the next line's easing.
    let easing: CSSTransition | undefined;
    const watch = new MutationObserver(() => {
      if (frame.getAttribute("data-growing") !== "grow") return;
      easing = frame.getAnimations().find((animation): animation is CSSTransition => animation instanceof CSSTransition && animation.transitionProperty === "height");
      easing?.pause();
    });
    watch.observe(frame, { attributes: true, attributeFilter: ["data-growing"] });
    try {
      await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
      await expect.poll(() => easing?.playState).toBe("paused");
    } finally {
      watch.disconnect();
    }
    expect(textarea.value).toBe("One\nTwo\n");
    expect(textarea.getBoundingClientRect().width).toBe(width);
    expect(frame.getAttribute("data-growing")).toBe("grow");
    await act(() => host.querySelector<HTMLElement>('[data-ouro-part="expand"]')!.click());
    expect(frame.hasAttribute("data-growing")).toBe(false);
    expect(moves).toHaveLength(1);
    await moves[0]!.playing;
    expect(frame.getBoundingClientRect().height).toBeCloseTo(moves[0]!.to, 0);
    expect(frame.style.height).toBe("");
  });

  it("reads no height in a render that comes before the first frame has measured the box", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    // Both commits run now, one after the other, before the browser draws a frame.
    flushSync(() => root.render(<Composer label="Reply" value="One" onValueChange={() => {}} onSend={() => {}} />));
    const frame = host.querySelector<HTMLElement>("[data-ouro-composer-frame]")!;
    const reads = watchLayoutReads();
    flushSync(() => root.render(<Composer label="Reply" value="One more" onValueChange={() => {}} onSend={() => {}} />));
    reads.stop();
    await act(async () => {});
    // WebKit's textarea, which the browser cannot size by its content, reads its ancestors' scroll offsets as it measures (test/mount-reads.test.tsx says why).
    expect(reads.reads.filter(({ target, name }) => target === frame && name !== "scrollTop").map(({ name }) => name)).toEqual([]);
  });

  it("starts height easing in the text commit before ResizeObserver delivery and reports no ResizeObserver loop error when body is observed", async () => {
    const errors: string[] = [];
    const record = (event: ErrorEvent) => void errors.push(String(event.message || event.error));
    const bodyObserver = new ResizeObserver(() => {});
    bodyObserver.observe(document.body);
    window.addEventListener("error", record);
    const host = document.createElement("div");
    host.style.cssText = "width:480px;padding:24px";
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    try {
      await act(async () => root.render(<Composer label="Reply" value="One" onValueChange={() => {}} onSend={() => {}} />));
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const frame = host.querySelector<HTMLElement>("[data-ouro-composer-frame]")!;
      // Growing the controlled text commits and starts easing synchronously before any ResizeObserver fires.
      flushSync(() => root.render(<Composer label="Reply" value={"One\nTwo"} onValueChange={() => {}} onSend={() => {}} />));
      expect(frame.getAttribute("data-growing")).toBe("grow");
      await expect.poll(() => frame.hasAttribute("data-growing")).toBe(false);
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      // A width change in the same tick as a text change takes the new height at once without easing.
      host.style.width = "160px";
      flushSync(() => root.render(<Composer label="Reply" value={"One\nTwo\nThree\nFour"} onValueChange={() => {}} onSend={() => {}} />));
      expect(frame.hasAttribute("data-growing")).toBe(false);
      // A follow-up growth in the same tick, before ResizeObserver delivers, uses the recorded size and eases as a grow.
      flushSync(() => root.render(<Composer label="Reply" value={"One\nTwo\nThree\nFour\nFive"} onValueChange={() => {}} onSend={() => {}} />));
      expect(frame.getAttribute("data-growing")).toBe("grow");
      await expect.poll(() => frame.hasAttribute("data-growing")).toBe(false);
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      // A text change while the box is mid-expand/collapse (data-ouro-moving) also skips easing.
      frame.setAttribute("data-ouro-moving", "grow");
      flushSync(() => root.render(<Composer label="Reply" value="One" onValueChange={() => {}} onSend={() => {}} />));
      expect(frame.hasAttribute("data-growing")).toBe(false);
      frame.removeAttribute("data-ouro-moving");
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    } finally {
      window.removeEventListener("error", record);
      bodyObserver.disconnect();
    }
    expect(errors).toEqual([]);
  });

  it("stops growing at a share of the window, under maxRows, then scrolls", async () => {
    const was = [window.innerWidth, window.innerHeight] as const;
    await page.viewport(480, 400);
    try {
      const { frame, textarea } = await render(<Composer label="Reply" maxRows={30} onSend={() => {}} />);
      // The whole text in one input: the cap is what is checked, not each line on its way.
      await userEvent.fill(textarea, Array.from({ length: 25 }, (_, line) => `Line ${line}`).join("\n"));
      await expect.poll(() => frame.hasAttribute("data-growing")).toBe(false);
      expect(textarea.getBoundingClientRect().height).toBeLessThanOrEqual(400 * 0.4 + 0.5);
      expect(textarea.getBoundingClientRect().height).toBeGreaterThan(400 * 0.4 - parseFloat(getComputedStyle(textarea).lineHeight) - 0.5);
      expect(textarea.scrollHeight).toBeGreaterThan(textarea.clientHeight);
    } finally {
      await page.viewport(...was);
    }
  });

  it("keeps a draft's last line in reach when only the window's height changes, and gives the draft its room back", async () => {
    const was = [window.innerWidth, window.innerHeight] as const;
    await page.viewport(480, 900);
    try {
      const { frame, textarea } = await render(<Composer label="Reply" maxRows={30} onSend={() => {}} />);
      await userEvent.fill(textarea, Array.from({ length: 10 }, (_, line) => `Line ${line}`).join("\n"));
      await expect.poll(() => frame.hasAttribute("data-growing")).toBe(false);
      const [whole, width] = [textarea.offsetHeight, textarea.offsetWidth];
      expect(whole).toBeGreaterThan(400 * 0.4 + 1);
      await page.viewport(480, 400);
      await expect.poll(() => textarea.offsetHeight).toBeLessThanOrEqual(400 * 0.4 + 1);
      await expect.poll(() => getComputedStyle(textarea).overflowY).toBe("auto");
      expect(textarea.offsetWidth).toBe(width);
      await page.viewport(480, 900);
      await expect.poll(() => textarea.offsetHeight).toBe(whole);
    } finally {
      await page.viewport(...was);
    }
  });
});
