import { composeStories, setProjectAnnotations } from "@storybook/react";
import type { ComponentType } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import "../../app.css";
import { OuroProvider } from "@/registry/ouro/lib/ouro/ouro-provider";
import type { RunResult } from "../probe/probe";
import { fixtures } from "./motion-fixtures";

setProjectAnnotations([]);
const modules = import.meta.glob<Parameters<typeof composeStories>[0]>("../../registry/**/*.stories.tsx", { eager: true });
type Play = (context: { canvasElement: HTMLElement }) => Promise<void>;
const stories = new Map<string, { Story: ComponentType; play: Play | undefined; holdIntervals: boolean }>();
for (const [path, module] of Object.entries(modules).sort(([a], [b]) => a.localeCompare(b))) {
  const file = path.replace(/^.*\/([\w-]+)\.stories\.tsx$/, "$1");
  for (const [name, Story] of Object.entries(composeStories(module))) {
    const id = `${file}/${name}`;
    if (stories.has(id)) throw new Error(`Duplicate story ${id}.`);
    const composed = Story as ComponentType & { play?: Play; parameters?: { ouroCheck?: { holdIntervals?: boolean } } };
    stories.set(id, { Story: composed, play: composed.play, holdIntervals: composed.parameters?.ouroCheck?.holdIntervals === true });
  }
}
for (const [name, Story] of Object.entries(fixtures)) {
  const fixture = Story as ComponentType & { play?: Play; holdIntervals?: boolean };
  stories.set(name, { Story, play: fixture.play, holdIntervals: fixture.holdIntervals === true });
}

const host = document.getElementById("root")!;
let root: Root | undefined;
document.addEventListener("click", (event) => (event.target as Element | null)?.closest?.("a[href]") && event.preventDefault());
document.addEventListener("submit", (event) => event.preventDefault());
const frame = () => new Promise<number>((done) => requestAnimationFrame(done));
// A story that declares `ouroCheck.holdIntervals` moves on an interval for as long as it shows (RouteProgress's trickle).
// Its intervals run while the sweep interacts, and are held once it waits for the story to rest, as Ouro check holds them.
let holding = false;
const setIntervalNative = window.setInterval.bind(window);
window.setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) =>
  setIntervalNative(() => {
    if (!holding && typeof handler === "function") handler(...args);
  }, timeout)) as typeof window.setInterval;
const selector = "[data-ouro-control], button, a[href], summary, input:not([type=hidden]), select, textarea, [contenteditable=true], [tabindex], [role=button], [role=link], [role=checkbox], [role=radio], [role=switch], [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=option], [role=slider], [role=spinbutton], [role=combobox], [role=separator], [role=treeitem], [role=scrollbar], [role=textbox], [role=searchbox], [data-feel-drag]";

function describe(element: Element): string {
  const parts: string[] = [];
  for (let node: Element | null = element; node && node !== host && node !== document.body; node = node.parentElement) {
    const ouro = node.getAttribute("data-ouro-control");
    const part = node.getAttribute("data-ouro-part");
    // Base UI puts focus guards beside a trigger while its popup is open; counting them would rename the trigger.
    const index = node.parentElement ? [...node.parentElement.children].filter((child) => !child.hasAttribute("data-base-ui-focus-guard")).indexOf(node) : 0;
    parts.unshift(`${node.tagName.toLowerCase()}${ouro ? `[${ouro}${part ? `:${part}` : ""}]` : ""}:${index}`);
  }
  return parts.join(">");
}

function controls(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(selector)].filter((control) => {
    const rect = control.getBoundingClientRect();
    const style = getComputedStyle(control);
    return rect.width > 0 && rect.height > 0 && !control.matches(":disabled, [aria-disabled=true], [data-disabled], [inert], [type=hidden]") &&
      !control.closest("[inert], [aria-hidden=true]") && style.visibility !== "hidden" && style.display !== "none";
  });
}

function reachablePoint(element: HTMLElement): { x: number; y: number } | undefined {
  const rect = element.getBoundingClientRect();
  const label = element.closest("label");
  for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.25], [0.5, 0.75], [0.15, 0.15], [0.85, 0.85]] as const) {
    const x = rect.x + rect.width * fx;
    const y = rect.y + rect.height * fy;
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
    const hit = document.elementFromPoint(x, y);
    if (hit && (element.contains(hit) || hit.contains(element) || (label && label.contains(hit)))) return { x, y };
  }
  return undefined;
}

/**
 * Whether a control is visually hidden, as a skip link is until it takes focus and a screen reader's Dismiss button always
 * is: a box of 1 CSS px or less that clips what it holds. No pointer can reach it, so the keyboard pass does.
 */
function visuallyHidden(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return rect.width <= 1 && rect.height <= 1 && (style.clipPath !== "none" || (style.clip !== "auto" && style.clip !== "") || style.overflow !== "visible");
}

/** Waits until nothing finite animates and nothing is settling for 200ms, up to 4s: a delayed open (a tooltip's) included. */
async function rest(): Promise<void> {
  const start = performance.now();
  let quietSince = performance.now();
  while (performance.now() - start < 4000) {
    await frame();
    const moving = document.getAnimations().some((animation) => animation.effect?.getComputedTiming().iterations !== Infinity && animation.playState !== "finished") ||
      !!document.querySelector("[data-ouro-settling]");
    if (moving) quietSince = performance.now();
    else if (performance.now() - quietSince >= 200) return;
  }
}

/** Renders a story afresh, runs its play function, and waits for it to rest. Returns the play function's error, if any. */
async function mount(name: string): Promise<string | undefined> {
  const story = stories.get(name);
  if (!story) throw new Error(`No story ${name}.`);
  holding = false;
  root?.unmount();
  // The old tree's cleanups run before the new one mounts, so a store it held (a timer's) lets go and reads afresh.
  await frame();
  for (const portal of [...document.body.children]) if (portal !== host && portal.tagName !== "SCRIPT") portal.remove();
  document.documentElement.style.cssText = "background: var(--background); color: var(--foreground)";
  document.body.style.cssText = "margin: 0; font-family: system-ui, sans-serif";
  root = createRoot(host);
  const Story = story.Story;
  flushSync(() => root!.render(<OuroProvider><div style={{ padding: 24 }}><Story /></div></OuroProvider>));
  await document.fonts.ready;
  await frame();
  await frame();
  if (!story.play) return undefined;
  // A play function brings the story to the state it shows, as Storybook runs it after rendering.
  try {
    await story.play({ canvasElement: host });
  } catch (error) {
    return String(error);
  }
  await rest();
  return undefined;
}

/** Why a pointer cannot reach a control: what covers its middle, or where its box lies. */
function blocked(element: HTMLElement): string {
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  const box = `${Math.round(rect.width)}x${Math.round(rect.height)} at ${Math.round(rect.x)},${Math.round(rect.y)}`;
  const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
  if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return `its box (${box}) is outside the ${innerWidth}x${innerHeight} window`;
  const hit = document.elementFromPoint(x, y);
  const clip = [style.clipPath !== "none" ? `clip-path ${style.clipPath}` : "", style.clip !== "auto" && style.clip ? `clip ${style.clip}` : "", style.pointerEvents === "none" ? "pointer-events none" : "", Number(style.opacity) < 1 ? `opacity ${style.opacity}` : ""].filter(Boolean).join(", ");
  return `${box}${clip ? `, ${clip}` : ""}; its middle hits ${hit ? describe(hit) : "nothing"}`;
}

/** Why a target is not among the controls: gone from the page, or there but not one a person can operate now. */
function absent(target: string): string {
  const all = [...document.querySelectorAll<HTMLElement>(selector)];
  const element = all.find((candidate) => describe(candidate) === target);
  if (!element) {
    // The control most like it, by how many of its innermost steps match, says what moved.
    const steps = target.split(">");
    const shared = (path: string) => {
      const other = path.split(">");
      let count = 0;
      while (count < steps.length && count < other.length && steps[steps.length - 1 - count] === other[other.length - 1 - count]) count++;
      return count;
    };
    const closest = all.map(describe).map((path) => ({ path, count: shared(path) })).sort((a, b) => b.count - a.count)[0];
    return `absent from the page${closest && closest.count >= 2 ? `; the closest is ${closest.path}` : ""}`;
  }
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return `present but ${rect.width <= 0 || rect.height <= 0 ? "without a box" : style.display === "none" || style.visibility === "hidden" ? "hidden" : element.closest("[inert], [aria-hidden=true]") ? "inert or aria-hidden" : "disabled"}`;
}

/** The axis a drag moves along: a separator moves across its own line, a slider along it. */
function axisOf(element: Element): "x" | "y" {
  const vertical = element.getAttribute("aria-orientation") === "vertical";
  return element.getAttribute("role") === "separator" ? (vertical ? "x" : "y") : vertical ? "y" : "x";
}

function targetInfo(element: HTMLElement) {
  const role = element.getAttribute("role") ?? "";
  const input = element instanceof HTMLInputElement ? element.type : "";
  const typing = element instanceof HTMLTextAreaElement || element.isContentEditable ||
    (element instanceof HTMLInputElement && ["text", "search", "email", "url", "tel", "password", "number"].includes(input));
  const arrows = ["slider", "spinbutton", "combobox", "option", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "radio", "separator", "treeitem", "scrollbar"].includes(role) ||
    element instanceof HTMLSelectElement || ["range", "number", "radio"].includes(input);
  // A separator that takes focus is a splitter or a resize edge a pointer can drag (WAI-ARIA's window splitter).
  const gesture = element.matches('input[type=range]') ? "range" : element.matches('[data-ouro-control="resizable"][data-ouro-part="handle"], [data-feel-drag], [role=slider], [role=separator][tabindex]:not([tabindex="-1"])') ? "drag" : undefined;
  const menu = element.getAttribute("aria-haspopup") === "menu" || /menu/.test(element.getAttribute("data-ouro-control") ?? "");
  return { target: describe(element), typing, arrows, gesture, menu };
}

const calls = {
  info: () => ({ stories: [...stories.keys()] }),
  async prepare(name: string) {
    const playError = await mount(name);
    const feel = window.ouroFeel;
    if (!feel) throw new Error("Ouro Feel's probe did not load.");
    feel.watchMotion({ case: name });
    return { playError };
  },
  /** Renders the story afresh under the same watch, when what the sweep interacted with took a control away or covered it. */
  reset: (name: string) => mount(name),
  /** Waits for the story to rest, holding its intervals first when it declares them. */
  async rest(name: string) {
    if (stories.get(name)?.holdIntervals) holding = true;
    await rest();
  },
  beginFrequent(name: string) {
    const feel = window.ouroFeel;
    if (!feel) throw new Error("Ouro Feel's probe did not load.");
    holding = false;
    feel.watchMotion({ case: name, frequent: true });
  },
  targets: () => controls().map(targetInfo),
  async locate(target: string, focus: boolean) {
    const element = controls().find((control) => describe(control) === target);
    if (!element) return { target, absent: absent(target) };
    element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    if (focus) element.focus();
    await frame();
    let point = reachablePoint(element);
    for (let attempt = 0; !point && attempt < 3; attempt++) {
      await frame();
      element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      await frame();
      point = reachablePoint(element);
    }
    const rect = element.getBoundingClientRect();
    return { ...targetInfo(element), x: point?.x ?? rect.x + rect.width / 2, y: point?.y ?? rect.y + rect.height / 2,
      reachable: !!point,
      concealed: !point && visuallyHidden(element),
      ...(point ? {} : { blocked: blocked(element) }),
      focused: document.activeElement === element,
      axis: axisOf(element) };
  },
  beginGesture(name: string, target: string) {
    const element = controls().find((control) => describe(control) === target);
    if (!element) return false;
    holding = false;
    for (const old of document.querySelectorAll("[data-feel-motion-target]")) old.removeAttribute("data-feel-motion-target");
    element.setAttribute("data-feel-motion-target", "");
    const feel = window.ouroFeel;
    if (!feel) throw new Error("Ouro Feel's probe did not load.");
    feel.watchMotion({ case: name, gesture: "[data-feel-motion-target]", axis: axisOf(element) });
    return true;
  },
  async finish(): Promise<RunResult & { stillMoving: string[] }> {
    const feel = window.ouroFeel;
    if (!feel) throw new Error("Ouro Feel's probe did not load.");
    await frame();
    await frame();
    const running = document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity && animation.playState !== "finished");
    const settling = [...document.querySelectorAll("[data-ouro-settling]")];
    const result = feel.stopMotion(running.length === 0 && settling.length === 0);
    const named = (animation: Animation) => "transitionProperty" in animation ? `transition ${(animation as CSSTransition).transitionProperty}` :
      "animationName" in animation ? `animation ${(animation as CSSAnimation).animationName}` : "script animation";
    const target = (animation: Animation) => animation.effect instanceof KeyframeEffect && animation.effect.target ? describe(animation.effect.target) : "no element";
    return { ...result, stillMoving: [
      ...running.map((animation) => `${named(animation)} on ${target(animation)}, ${animation.playState} at ${Math.round(Number(animation.currentTime ?? 0))}ms of ${Math.round(Number(animation.effect?.getComputedTiming().endTime ?? 0))}ms`),
      ...settling.map((element) => `data-ouro-settling on ${describe(element)}`),
    ] };
  },
};

window.ouroFeelCalls = calls as unknown as Record<string, (...args: never[]) => unknown>;
