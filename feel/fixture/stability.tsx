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

async function settle(nextFrame = frame): Promise<boolean> {
  const start = performance.now();
  let quiet = 0;
  let count = document.body.querySelectorAll("*").length;
  while (performance.now() - start < 4000) {
    await nextFrame();
    const now = document.body.querySelectorAll("*").length;
    const running = document.getAnimations().some((animation) => animation.effect?.getComputedTiming().iterations !== Infinity && animation.playState !== "finished");
    quiet = !running && !document.querySelector("[data-ouro-settling]") && now === count ? quiet + 1 : 0;
    count = now;
    if (quiet >= 3) return true;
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

export interface StabilityRun {
  story: string;
  phase: "boot" | "panel-toggle" | "split";
  target?: string;
  settled?: boolean;
  result: LayoutStabilityResult;
}

const calls = {
  info: () => ({ stories: [...stories.keys()] }),
  async boot(name: string): Promise<StabilityRun> {
    const watch = window.ouroFeel!.layoutStability();
    const bootStart = performance.now();
    let result: LayoutStabilityResult;
    try {
      watch.phase("boot");
      render(name);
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
    }
    return { story: name, phase: "boot", result };
  },
  async targets(name: string): Promise<{ targets: string[]; settled: boolean }> {
    render(name);
    await document.fonts.ready;
    await play(name);
    const firstSettled = await settle();
    await delay(600);
    const settled = await settle() && firstSettled;
    return { targets: controls().map(describe), settled };
  },
  async panel(name: string, index: number): Promise<StabilityRun | null> {
    render(name);
    await document.fonts.ready;
    await play(name);
    const firstSettled = await settle();
    await delay(600);
    const settled = await settle() && firstSettled;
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
      // A control that names no panel is answered by the component that owns it: that component's own reflow is the response to the input.
      watch.phase(phase, controlled === null ? target.parentElement?.closest("[data-ouro]") ?? null : document.getElementById(controlled));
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

window.ouroFeelCalls = calls as unknown as Record<string, (...args: never[]) => unknown>;
