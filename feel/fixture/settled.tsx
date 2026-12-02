import { composeStories, setProjectAnnotations } from "@storybook/react";
import type { ComponentType } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import "../../app.css";
import { OuroProvider } from "@/registry/ouro/lib/ouro/ouro-provider";
import { moves, type Box, type Move } from "../transition-check";
import { fixtures } from "./settled-fixtures";

// The page Ouro Feel's settled-stillness check opens (feel/settled.mts): after a click or a keypress in a story, nothing moves.
// It renders one story, acts on one of its controls, waits until its transitions and animations have finished, then reads every
// element's box on each frame for SAMPLE_MS. A box that changes with no input in between is a move. Motion is left on, because
// the check is about what happens after it ends. The input is dispatched by the page, so any host can run it, the bare WKWebView host too.

setProjectAnnotations([]);
const modules = import.meta.glob<Parameters<typeof composeStories>[0]>("../../registry/**/*.stories.tsx", { eager: true });

const stories = new Map<string, ComponentType>();
for (const [path, module] of Object.entries(modules).sort(([a], [b]) => (a < b ? -1 : 1))) {
  const file = path.replace(/^.*\/([\w-]+)\.stories\.tsx$/, "$1");
  for (const [name, Story] of Object.entries(composeStories(module))) stories.set(`${file}/${name}`, Story as unknown as ComponentType);
}
for (const [name, Fixture] of Object.entries(fixtures)) stories.set(name, Fixture);

/** How long the boxes are watched once the story has settled. */
const SAMPLE_MS = 300;
/** The longest a story may take to settle. */
const SETTLE_LIMIT_MS = 4000;
/** Frames in a row the story must show nothing running and the same elements, to count as settled. */
const QUIET_FRAMES = 3;
/** How long a story is given to finish the timers it starts on arrival (a search that answers after 400 ms) before it is acted on. */
const ARRIVAL_MS = 600;
/** Stories whose motion is on their own clock, so there is no moment they are still: a streamed reply, and a bar that trickles while a navigation loads. */
const OWN_CLOCK = new Set(["markdown/Streaming", "route-progress/InContext"]);

export type Interaction = "click" | "key";

export interface SettledRun {
  story: string;
  interaction: Interaction;
  /** The control acted on, as a path. Absent when the story has no control to act on. */
  target?: string;
  /** Milliseconds from the input until the story settled, or the limit when it never did. */
  settledMs: number;
  settled: boolean;
  /** Frames sampled once settled. */
  frames: number;
  moves: Move[];
}

const host = document.getElementById("root")!;
let root: Root | undefined;

// A link or a form in a story would leave the page the check measures, so a click on one does nothing but its handlers.
document.addEventListener("click", (event) => (event.target as Element | null)?.closest?.("a[href]") && event.preventDefault());
document.addEventListener("submit", (event) => event.preventDefault());

// A smooth scroll is the browser's, not an animation the page lists, so a scroll event keeps the page from counting as quiet.
let scrolled = false;
document.addEventListener("scroll", () => (scrolled = true), true);

const frame = () => new Promise<number>((done) => requestAnimationFrame(done));

/** A path that names one element in the page: each ancestor's tag, data-ouro name, part and place among its siblings. */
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

/** The controls a person could act on, those that open or toggle something first, one for each part. */
function controls(): HTMLElement[] {
  const all = [...document.querySelectorAll<HTMLElement>("[data-ouro-control]")].filter((control) => {
    const rect = control.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && !control.matches(":disabled, [aria-disabled=true], [data-disabled]") && getComputedStyle(control).visibility !== "hidden";
  });
  const opens = (control: HTMLElement) => control.hasAttribute("aria-expanded") || control.hasAttribute("aria-haspopup") || control.hasAttribute("aria-pressed") || control.hasAttribute("aria-controls");
  const ordered = [...all.filter(opens), ...all.filter((control) => !opens(control))];
  const seen = new Set<string>();
  return ordered.filter((control) => {
    const part = `${control.getAttribute("data-ouro-control")}:${control.getAttribute("data-ouro-part")}`;
    return !seen.has(part) && !!seen.add(part);
  });
}

/** A running animation that never ends (a spinner), which the check cannot wait on: its element and what is in it are left out. */
function endless(): Element[] {
  return document
    .getAnimations()
    .filter((animation) => animation.effect?.getComputedTiming().iterations === Infinity)
    .map((animation) => (animation.effect as KeyframeEffect).target)
    .filter((target): target is Element => !!target);
}

/** What is still moving: finite animations and transitions, and the springs Ouro marks while they run. */
const running = () =>
  document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity && animation.playState !== "finished").length +
  document.querySelectorAll("[data-ouro-settling]").length;

/** Every element's box in the page except the endless animations' and what is in them. */
function boxes(): Map<Element, Box> {
  const skip = endless();
  const read = new Map<Element, Box>();
  for (const element of document.body.querySelectorAll("*")) {
    if (element.tagName === "SCRIPT" || element.tagName === "STYLE" || skip.some((endlessOne) => endlessOne.contains(element))) continue;
    const { x, y, width, height } = element.getBoundingClientRect();
    read.set(element, { x, y, width, height });
  }
  return read;
}

/** Dispatches what a pointer does on a control: down, up, click. */
function click(control: HTMLElement): void {
  const rect = control.getBoundingClientRect();
  const init = { bubbles: true, cancelable: true, composed: true, clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2, button: 0, view: window };
  control.focus();
  control.dispatchEvent(new PointerEvent("pointerdown", { ...init, pointerType: "mouse", isPrimary: true, buttons: 1 }));
  control.dispatchEvent(new MouseEvent("mousedown", { ...init, buttons: 1 }));
  control.dispatchEvent(new PointerEvent("pointerup", { ...init, pointerType: "mouse", isPrimary: true }));
  control.dispatchEvent(new MouseEvent("mouseup", init));
  // A control drawn as SVG has no click method, so it takes the event a click would send.
  if (typeof control.click === "function") control.click();
  else control.dispatchEvent(new MouseEvent("click", init));
}

/** Dispatches a key on a control: ArrowDown, then Enter, which open a menu, a listbox or a row's action as a person's keys do. */
function press(control: HTMLElement): void {
  control.focus();
  for (const key of ["ArrowDown", "Enter"]) {
    for (const type of ["keydown", "keyup"]) control.dispatchEvent(new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true, composed: true }));
  }
}

const calls = {
  /** The stories the page can render. The made-up fixtures come last, and the runner takes them only when asked. */
  info: () => ({ stories: [...stories.keys()], dpr: devicePixelRatio }),
  /**
   * Renders `name` alone, acts on its `index`th control by click or key, waits until it settles, and watches every box for
   * SAMPLE_MS. Reports no target when the story has no such control.
   */
  async run(name: string, interaction: Interaction, index: number): Promise<SettledRun> {
    const Story = stories.get(name);
    if (!Story) throw new Error(`No story ${name}.`);
    root?.unmount();
    for (const portal of [...document.body.children]) if (portal !== host && portal.tagName !== "SCRIPT") portal.remove();
    document.documentElement.style.cssText = "background: var(--background); color: var(--foreground)";
    document.body.style.cssText = "margin: 0; font-family: system-ui, sans-serif";
    root = createRoot(host);
    flushSync(() => root!.render(<OuroProvider><div style={{ padding: 24 }}><Story /></div></OuroProvider>));
    await document.fonts.ready;
    // The story's own arrival (an entrance, an async load) is not the interaction's, so it settles first.
    await settle();
    await new Promise((done) => setTimeout(done, ARRIVAL_MS));
    await settle();
    const target = controls()[index];
    const none = { story: name, interaction, settledMs: 0, settled: true, frames: 0, moves: [] };
    if (!target || OWN_CLOCK.has(name)) return none;
    const path = describe(target);
    if (interaction === "click") click(target);
    else press(target);
    const settledIn = await settle();
    const found: Move[] = [];
    let before = boxes();
    const start = await frame();
    let frames = 0;
    for (let now = start; now - start < SAMPLE_MS; frames++) {
      now = await frame();
      const after = boxes();
      found.push(...moves(before, after, frames + 1, Math.round(now - start), describe));
      before = after;
    }
    return { story: name, interaction, target: path, settledMs: settledIn.ms, settled: settledIn.settled, frames, moves: found };
  },
};

/** Waits until nothing is running and the page holds the same elements for QUIET_FRAMES frames in a row, or SETTLE_LIMIT_MS. */
async function settle(): Promise<{ ms: number; settled: boolean }> {
  const begin = performance.now();
  // The first frames after an input are where an entrance or a transition begins, so none counts as quiet yet.
  await frame();
  await frame();
  let quiet = 0;
  let count = document.body.querySelectorAll("*").length;
  while (quiet < QUIET_FRAMES) {
    if (performance.now() - begin > SETTLE_LIMIT_MS) return { ms: Math.round(performance.now() - begin), settled: false };
    await frame();
    const now = document.body.querySelectorAll("*").length;
    quiet = running() === 0 && now === count && !scrolled ? quiet + 1 : 0;
    scrolled = false;
    count = now;
  }
  return { ms: Math.round(performance.now() - begin), settled: true };
}

declare global {
  interface Window {
    ouroFeelCalls?: Record<string, (...args: never[]) => unknown>;
  }
}
window.ouroFeelCalls = calls as unknown as Record<string, (...args: never[]) => unknown>;
