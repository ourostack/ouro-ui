import { composeStories, setProjectAnnotations } from "@storybook/react";
import type { ComponentType } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import "../../app.css";
import { OuroProvider } from "@/registry/ouro/lib/ouro/ouro-provider";
import type { LayoutStabilityResult } from "../probe/probe";
import { stabilityFixtures } from "./stability-fixtures";

setProjectAnnotations([]);
const modules = import.meta.glob<Parameters<typeof composeStories>[0]>("../../registry/**/*.stories.tsx", { eager: true });
const stories = new Map<string, ComponentType>();
for (const [path, module] of Object.entries(modules).sort(([a], [b]) => (a < b ? -1 : 1))) {
  const file = path.replace(/^.*\/([\w-]+)\.stories\.tsx$/, "$1");
  for (const [name, Story] of Object.entries(composeStories(module))) stories.set(`${file}/${name}`, Story as unknown as ComponentType);
}
for (const [name, Fixture] of Object.entries(stabilityFixtures)) stories.set(name, Fixture);

const host = document.getElementById("root")!;
let root: Root | undefined;
const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
type PlayStory = ComponentType & { play?: (context: { canvasElement: HTMLElement }) => Promise<void> };

document.addEventListener("click", (event) => (event.target as Element | null)?.closest?.("a[href]") && event.preventDefault());
document.addEventListener("submit", (event) => event.preventDefault());

function describe(element: Element): string {
  const parts: string[] = [];
  for (let node: Element | null = element; node && node !== host && node !== document.body; node = node.parentElement) {
    const ouro = node.getAttribute("data-ouro");
    const part = node.getAttribute("data-ouro-part");
    const index = node.parentElement ? [...node.parentElement.children].indexOf(node) : 0;
    parts.unshift(`${node.tagName.toLowerCase()}${ouro ? `[${ouro}${part ? `:${part}` : ""}]` : ""}:${index}`);
  }
  return parts.join(">");
}

function controls(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("[data-ouro-control][aria-expanded], [data-ouro-control][aria-controls], [data-ouro-control][aria-haspopup], [data-ouro-control][aria-pressed], [data-ouro-control][role=separator]")]
    .filter((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && !element.matches(":disabled, [aria-disabled=true], [data-disabled]") && getComputedStyle(element).visibility !== "hidden";
    });
}

function render(name: string): void {
  const Story = stories.get(name);
  if (!Story) throw new Error(`No story ${name}.`);
  root?.unmount();
  for (const portal of [...document.body.children]) if (portal !== host && portal.tagName !== "SCRIPT") portal.remove();
  document.documentElement.style.cssText = "background: var(--background); color: var(--foreground)";
  document.body.style.cssText = "margin: 0; font-family: system-ui, sans-serif";
  root = createRoot(host);
  flushSync(() => root!.render(<OuroProvider><div style={{ padding: 24 }}><Story /></div></OuroProvider>));
}

async function play(name: string): Promise<void> {
  await (stories.get(name) as PlayStory).play?.({ canvasElement: host });
}

const STREAM_QUIET_MS = 150;

async function settle(nextFrame = frame, quietMs = 0): Promise<boolean> {
  const start = performance.now();
  let quiet = 0;
  const measure = () => `${document.body.querySelectorAll("*").length}:${document.body.textContent?.length ?? 0}`;
  let count = measure();
  let changed = start;
  while (performance.now() - start < 4000) {
    await nextFrame();
    const now = measure();
    const running = document.getAnimations().some((animation) => animation.effect?.getComputedTiming().iterations !== Infinity && animation.playState !== "finished");
    if (now !== count) changed = performance.now();
    quiet = !running && !document.querySelector("[data-ouro-settling]") && now === count ? quiet + 1 : 0;
    count = now;
    // Before a press, a timer-driven stream can pause for a few frames between steps, so a quiet spell is also a stretch of time. A recording window never waits on it.
    if (quiet >= 3 && performance.now() - changed >= quietMs) return true;
  }
  return false;
}

function click(control: HTMLElement): void {
  const rect = control.getBoundingClientRect();
  const init = { bubbles: true, cancelable: true, composed: true, clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2, button: 0, view: window };
  control.focus();
  control.dispatchEvent(new PointerEvent("pointerdown", { ...init, pointerType: "mouse", isPrimary: true, buttons: 1 }));
  control.dispatchEvent(new MouseEvent("mousedown", { ...init, buttons: 1 }));
  control.dispatchEvent(new PointerEvent("pointerup", { ...init, pointerType: "mouse", isPrimary: true }));
  control.dispatchEvent(new MouseEvent("mouseup", init));
  control.click();
}

/** One animation frame as this page saw it: the rAF callback, then the task posted from it, which is when a painted sample is taken. */
export interface BootFrame {
  rafMs: number;
  sampleMs: number;
}

/** When the boot's first events happened, in milliseconds from the start of the watch, so a boot finding can be read against them. */
export interface BootTrace {
  /** The story's first commit returned. */
  mountMs: number;
  /** The first ResizeObserver delivery for the story host; absent when none arrived. */
  firstRoMs?: number;
  /** True when the first frame's sample was taken before the first ResizeObserver delivery. */
  sampledBeforeObserver: boolean;
  /** The first frames, then the frame each boot finding was judged in. */
  frames: BootFrame[];
  findings: { measure: string; element: string; frame: number; atMs: number; rafMs?: number; sampleMs?: number }[];
}

export interface StabilityRun {
  story: string;
  phase: "boot" | "panel-toggle" | "split";
  target?: string;
  settled?: boolean;
  result: LayoutStabilityResult;
  trace?: BootTrace;
}

const TRACED_FRAMES = 6;

function traceFrames(origin: number): { stop(): BootFrame[] } {
  const frames: BootFrame[] = [];
  const channel = new MessageChannel();
  let live = true;
  channel.port1.onmessage = (event: MessageEvent<number>) => {
    frames.push({ rafMs: event.data, sampleMs: performance.now() - origin });
  };
  const next = () => {
    if (!live) return;
    channel.port2.postMessage(performance.now() - origin);
    requestAnimationFrame(next);
  };
  requestAnimationFrame(next);
  return {
    stop() {
      live = false;
      channel.port1.close();
      return frames;
    },
  };
}

const calls = {
  info: () => ({ stories: [...stories.keys()] }),
  async boot(name: string): Promise<StabilityRun> {
    const bootStart = performance.now();
    const tracer = traceFrames(bootStart);
    let firstRoMs: number | undefined;
    const observer = new ResizeObserver(() => {
      firstRoMs ??= performance.now() - bootStart;
    });
    observer.observe(host);
    const watch = window.ouroFeel!.layoutStability();
    let result: LayoutStabilityResult;
    let mountMs: number;
    try {
      watch.phase("boot");
      render(name);
      mountMs = performance.now() - bootStart;
      // The first sample is taken before waiting on fonts, animations, or arrival timers.
      await watch.ready();
      await frame();
      await frame();
      await delay(800);
      // Keep the arrival window, then allow finite animations to finish and sample quiet painted frames.
      await settle(() => window.ouroFeel!.painted());
      watch.endBoot();
      // A scroll thumb may take up to two seconds to show: the scroll measure judges only frames after that.
      await delay(Math.max(0, 2600 - (performance.now() - bootStart)));
    } finally {
      result = watch.stop();
      observer.disconnect();
    }
    const frames = tracer.stop();
    const judged = result.details.filter((detail) => detail.phase === "boot").map((detail) => {
      // A finding is judged in the sample taken when it was recorded: the last frame sampled at or before it.
      const at = frames.filter((f) => f.sampleMs <= detail.atMs + 2).pop();
      return { measure: detail.measure, element: detail.element, frame: detail.frame, atMs: detail.atMs, ...(at ? { rafMs: Math.round(at.rafMs * 10) / 10, sampleMs: Math.round(at.sampleMs * 10) / 10 } : {}) };
    });
    const round = (ms: number) => Math.round(ms * 10) / 10;
    const trace: BootTrace = {
      mountMs: round(mountMs),
      ...(firstRoMs === undefined ? {} : { firstRoMs: round(firstRoMs) }),
      sampledBeforeObserver: firstRoMs !== undefined && frames[0] !== undefined && frames[0].sampleMs < firstRoMs,
      frames: frames.slice(0, TRACED_FRAMES).map((f) => ({ rafMs: round(f.rafMs), sampleMs: round(f.sampleMs) })),
      findings: judged,
    };
    return { story: name, phase: "boot", result, trace };
  },
  async targets(name: string): Promise<{ targets: string[]; settled: boolean }> {
    render(name);
    await document.fonts.ready;
    await play(name);
    const firstSettled = await settle(frame, STREAM_QUIET_MS);
    await delay(600);
    const settled = await settle(frame, STREAM_QUIET_MS) && firstSettled;
    return { targets: controls().map(describe), settled };
  },
  async panel(name: string, index: number): Promise<StabilityRun | null> {
    render(name);
    await document.fonts.ready;
    await play(name);
    const firstSettled = await settle(frame, STREAM_QUIET_MS);
    await delay(600);
    const settled = await settle(frame, STREAM_QUIET_MS) && firstSettled;
    const target = controls()[index];
    if (!target) return null;
    const path = describe(target);
    const split = target.getAttribute("role") === "separator";
    const phase = split ? "split" : "panel-toggle";
    const watch = window.ouroFeel!.layoutStability();
    let result: LayoutStabilityResult;
    try {
      await watch.ready();
      const controlled = target.getAttribute("aria-controls");
      watch.phase(phase, controlled === null ? (split ? target.closest('[data-ouro="composer"]') : null) : document.getElementById(controlled));
      if (split) {
        target.focus();
        const key = target.getAttribute("aria-orientation") === "horizontal" ? "ArrowUp" : "ArrowRight";
        for (const type of ["keydown", "keyup"]) target.dispatchEvent(new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true, composed: true }));
      } else click(target);
      await frame();
      await frame();
      await delay(800);
      await settle(() => window.ouroFeel!.painted());
    } finally {
      result = watch.stop();
    }
    return { story: name, phase, target: path, settled, result };
  },
};

// PROBE ONLY (diag/behind-backdrop-panel-toggle): per-frame trace of Composer's expand move.
type R = { x: number; y: number; w: number; h: number } | null;
const rect = (element: Element | null | undefined): R => {
  if (!element) return null;
  const { x, y, width, height } = element.getBoundingClientRect();
  const round = (n: number) => Math.round(n * 100) / 100;
  return { x: round(x), y: round(y), w: round(width), h: round(height) };
};
const cut = (box: R, top: number, bottom: number): R => {
  if (!box) return null;
  const y0 = Math.max(box.y, top);
  const y1 = Math.min(box.y + box.h, bottom);
  return y1 > y0 ? { x: box.x, y: Math.round(y0 * 100) / 100, w: box.w, h: Math.round((y1 - y0) * 100) / 100 } : null;
};
function bbSnap(origin: number) {
  const composer = document.querySelector('[data-ouro="composer"]')!;
  const frameEl = composer.querySelector<HTMLElement>("[data-ouro-composer-frame]")!;
  const ring = composer.querySelector<HTMLElement>("[data-ouro-composer-ring]");
  const toolbar = frameEl.querySelector("[data-ouro-composer-toolbar]");
  const textarea = frameEl.querySelector("textarea");
  const toolRow = frameEl.children[0] ?? null;
  const surface = composer.parentElement!;
  const backdrop = surface.parentElement!;
  const story = backdrop.parentElement!;
  const style = getComputedStyle(frameEl);
  const inset = parseFloat(style.getPropertyValue("--ouro-composer-inset")) || 0;
  const frameBox = rect(frameEl)!;
  const clipped = style.clipPath !== "none";
  // The clip's top edge is the frame's top plus --ouro-composer-inset (moveClip); its sides and foot reach past the box.
  const visTop = clipped ? frameBox.y + inset : frameBox.y;
  const visBottom = frameBox.y + frameBox.h;
  const scrolls: string[] = [];
  for (let node: Element | null = composer; node; node = node.parentElement) {
    if (node.scrollTop || node.scrollLeft) scrolls.push(`${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ""}:${node.scrollTop}/${node.scrollLeft}`);
  }
  const animations = frameEl.getAnimations({ subtree: true }).concat(ring ? ring.getAnimations() : []).map((animation) => ({
    name: (animation as CSSAnimation).animationName ?? (animation as CSSTransition).transitionProperty ?? "?",
    target: ((animation.effect as KeyframeEffect | null)?.target as Element | null)?.getAttribute("data-ouro-part") ?? ((animation.effect as KeyframeEffect | null)?.target as Element | null)?.tagName ?? "?",
    play: animation.playState,
    pending: animation.pending,
    progress: (animation.effect as KeyframeEffect | null)?.getComputedTiming().progress ?? null,
    t: animation.currentTime === null ? null : Math.round(Number(animation.currentTime)),
  }));
  return {
    ms: Math.round((performance.now() - origin) * 10) / 10,
    scrollY,
    scrolls,
    moving: frameEl.getAttribute("data-ouro-moving"),
    expanded: composer.hasAttribute("data-expanded"),
    inset,
    gap: style.getPropertyValue("--ouro-composer-gap"),
    clip: style.clipPath === "none" ? "none" : `${style.clipPath.slice(0, 90)}…`,
    minHeight: style.minHeight,
    marginTop: style.marginTop,
    justify: style.justifyContent,
    storyRoot: rect(story),
    backdrop: rect(backdrop),
    surface: rect(surface),
    composer: rect(composer),
    frame: frameBox,
    ring: rect(ring),
    ringDisplay: ring ? getComputedStyle(ring).display : null,
    toolRow: rect(toolRow),
    toolbar: rect(toolbar),
    textarea: rect(textarea),
    visibleFrame: { y: Math.round(visTop * 100) / 100, h: Math.round((visBottom - visTop) * 100) / 100 },
    visibleToolRow: cut(rect(toolRow), visTop, visBottom),
    visibleTextarea: cut(rect(textarea), visTop, visBottom),
    animations,
  };
}
async function bbPrepare(name: string, index: number) {
  render(name);
  await document.fonts.ready;
  await play(name);
  await settle(frame, STREAM_QUIET_MS);
  await delay(600);
  const settled = await settle(frame, STREAM_QUIET_MS);
  const target = controls()[index]!;
  return { target, settled };
}
Object.assign(calls, {
  async bbTargets(name: string) {
    render(name);
    await document.fonts.ready;
    await settle(frame, STREAM_QUIET_MS);
    return controls().map(describe);
  },
  /** The sweep's own panel run, with a snapshot in the task after every rAF (what that frame painted). */
  async bbTrace(name: string, index: number, frames = 16, withWatch = true, collapse = false) {
    let { target, settled } = await bbPrepare(name, index);
    if (collapse) {
      click(target);
      await delay(1200);
      settled = await settle(frame, STREAM_QUIET_MS);
      target = controls()[index]!;
    }
    const path = describe(target);
    const watch = withWatch ? window.ouroFeel!.layoutStability() : null;
    const origin = performance.now();
    const samples: unknown[] = [];
    let result: LayoutStabilityResult | null = null;
    let pressWall = 0;
    try {
      if (watch) {
        await watch.ready();
        const controlled = target.getAttribute("aria-controls");
        watch.phase("panel-toggle", controlled === null ? null : document.getElementById(controlled));
      }
      samples.push({ label: "before-press", ...bbSnap(origin) });
      const channel = new MessageChannel();
      let count = 0;
      let done!: () => void;
      const finished = new Promise<void>((resolve) => (done = resolve));
      channel.port1.onmessage = (event: MessageEvent<number>) => {
        samples.push({ label: `frame ${count}`, rafMs: event.data, ...bbSnap(origin) });
        count += 1;
        if (count >= frames) done();
        else requestAnimationFrame(next);
      };
      const next = () => channel.port2.postMessage(Math.round((performance.now() - origin) * 10) / 10);
      requestAnimationFrame(next);
      pressWall = Date.now();
      click(target);
      samples.push({ label: "after-press-sync", ...bbSnap(origin) });
      await Promise.resolve();
      samples.push({ label: "after-press-microtask", ...bbSnap(origin) });
      await finished;
      channel.port1.close();
      if (watch) {
        await delay(800);
        await settle(() => window.ouroFeel!.painted());
      }
    } finally {
      if (watch) result = watch.stop();
    }
    const findings = result?.details.filter((detail) => detail.measure === "panelToggleGeometryJumps") ?? [];
    return { target: path, settled, pressWall, samples, findings: findings.map((f) => ({ element: f.element, frame: f.frame, atMs: f.atMs, valuePx: f.valuePx, before: f.before, after: f.after })), measures: result?.measures ?? null };
  },
  /** Presses, then holds every animation at its start, so the page can be pictured at chosen animation times. */
  async bbFreeze(name: string, index: number) {
    const { target } = await bbPrepare(name, index);
    const origin = performance.now();
    const before = bbSnap(origin);
    click(target);
    await frame();
    const held = document.getAnimations();
    for (const animation of held) {
      animation.pause();
      animation.currentTime = 0;
    }
    window.bbHeld = held;
    await frame();
    await frame();
    return { before, held: held.length, at0: bbSnap(origin) };
  },
  async bbStep(ms: number) {
    for (const animation of window.bbHeld ?? []) animation.currentTime = ms;
    await frame();
    await frame();
    return bbSnap(performance.now());
  },
});

declare global {
  interface Window {
    bbHeld?: Animation[];
  }
}

window.ouroFeelCalls = calls as unknown as Record<string, (...args: never[]) => unknown>;
