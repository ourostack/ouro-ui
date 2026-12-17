import { composeStories, setProjectAnnotations } from "@storybook/react";
import type { ComponentType } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import css from "../../app.css?inline";
import { OuroProvider } from "@/registry/ouro/lib/ouro/ouro-provider";
import { watchSquircleHosts } from "@/registry/ouro/lib/ouro/squircle-size";
import { fallbackCss } from "../../test/squircle-fallback";
import { stateCss, type CornerState } from "./states";

export type { CornerState };

// The page Ouro Feel's corner measure opens (feel/corners.mts). It renders one component story at a time, built as an app builds
// it (app.css through Tailwind and squircleCorners()), and puts it in a state, a scheme and a corner mode on request, so any host
// can picture it: a browser the runner launched or the bare WKWebView host, which knows nothing but how to take a picture.

setProjectAnnotations([]);
// These pictures simulate input states, including keyboard focus, rather than the page's pre-input state.
document.documentElement.setAttribute("data-ouro-input-seen", "");
document.documentElement.setAttribute("data-ouro-modality", "keyboard");
const modules = import.meta.glob<Parameters<typeof composeStories>[0]>("../../registry/**/*.stories.tsx", { eager: true });

/** Every story by `File/Story`, files and stories in a fixed order. */
const stories = new Map<string, ComponentType>();
for (const [path, module] of Object.entries(modules).sort(([a], [b]) => (a < b ? -1 : 1))) {
  const file = path.replace(/^.*\/([\w-]+)\.stories\.tsx$/, "$1");
  for (const [name, Story] of Object.entries(composeStories(module))) stories.set(`${file}/${name}`, Story as unknown as ComponentType);
}

// Fixtures for the measure's own tests (scripts/feel-corners.test.mjs), pictured only when the page is opened with ?fixtures so no
// real run measures them: a dashed box with the right fallback radius, and one whose fallback radius is deliberately wrong.
if (location.search.includes("fixtures")) {
  const box = (wrong: boolean) => () => (
    <div
      data-ouro="fixture"
      className="rounded-ouro-md border border-s-3 border-dashed"
      style={{ width: 96, height: 72, borderColor: "#0a64c8", background: "#e8f1fb", ...(wrong ? ({ "--sq-tl": "2px", "--sq-tr": "2px", "--sq-br": "2px", "--sq-bl": "2px" } as object) : {}) }}
    />
  );
  stories.set("fixture/DashedRight", box(false));
  stories.set("fixture/DashedWrongRadius", box(true));
}

export type CornerMode = "own" | "fallback" | "again";

// The compiled stylesheet, as text, so a state and the fallback are each one rewrite of it. Nothing moves while it is pictured.
const sheet = document.createElement("style");
document.head.append(sheet);
const still = document.createElement("style");
still.textContent = "*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }";
document.head.append(still);

// A countdown (PreviewBar's) ticks once a second and changes the width of what it shows between two pictures of the same state,
// so a timer of a second or more never fires while the page is pictured.
const setTimer = window.setTimeout.bind(window);
window.setTimeout = ((handler: TimerHandler, delay?: number, ...args: unknown[]) =>
  setTimer(delay !== undefined && delay >= 1000 ? () => undefined : handler, delay, ...args)) as typeof window.setTimeout;

const host = document.getElementById("root")!;
let root: Root | undefined;
let story = "";
let forced = false;
let stopSizing: (() => void) | undefined;

/** Puts each control in `state`: a class for a pseudo-class, or the attributes Ouro HX reads for disabled. */
function mark(state: CornerState): void {
  for (const control of document.querySelectorAll<HTMLElement>("[data-ouro-control]")) {
    control.classList.toggle("ouro-feel-hover", state === "hover" || state === "active");
    control.classList.toggle("ouro-feel-focus", state === "focus");
    control.classList.toggle("ouro-feel-active", state === "active");
    if (state === "disabled") {
      control.setAttribute("aria-disabled", "true");
      control.setAttribute("data-disabled", "");
      if ("disabled" in control) (control as HTMLButtonElement).disabled = true;
    }
  }
}

const sides = ["top", "right", "bottom", "left"] as const;

/**
 * Draws dashed and dotted borders solid, in the same width and colour, so both corner pictures compare one stroke path: where a
 * dash starts along a rounded corner is the engine's to choose, and a dash offset is no gap in the shape.
 */
export function solidBorders(root: ParentNode = document.body): void {
  for (const element of root.querySelectorAll<HTMLElement>("*")) {
    const style = getComputedStyle(element);
    for (const side of sides) {
      const kind = style.getPropertyValue(`border-${side}-style`);
      if (kind === "dashed" || kind === "dotted") element.style.setProperty(`border-${side}-style`, "solid");
    }
  }
}

/** Waits for two frames, so what was set is painted. */
const painted = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

/** Waits until every control's and its children's computed colours agree across three frames, and every control has the state, so a capture never lands mid-change. */
async function settled(state: CornerState): Promise<void> {
  const signature = () => {
    // A control a story draws late (a host handshake, a fetch) is marked as soon as it exists, so it never shows at rest.
    mark(state);
    return [...document.querySelectorAll("[data-ouro-control], [data-ouro-control] *")]
      .map((el) => {
        const style = getComputedStyle(el);
        return `${style.backgroundColor}|${style.color}|${style.borderTopColor}|${style.boxShadow}|${style.opacity}`;
      })
      .join(";");
  };
  let last = signature();
  for (let same = 0, frames = 0; same < 3 && frames < 90; frames++) {
    await painted();
    const now = signature();
    same = now === last ? same + 1 : 0;
    last = now;
  }
}

/** A squircle corner the page draws: its element, which corner, its box in CSS pixels and its radius. */
export interface Corner {
  element: string;
  corner: "tl" | "tr" | "br" | "bl";
  box: { x: number; y: number; width: number; height: number };
  radius: number;
}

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

const shapes = ["corner-top-left-shape", "corner-top-right-shape", "corner-bottom-right-shape", "corner-bottom-left-shape"];
const radii = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"];
const names = ["tl", "tr", "br", "bl"] as const;

/**
 * Every squircle corner in view. Where the engine has corner-shape it reads the corner's own shape; where it has not, or the
 * fallback is forced, it reads --corner-shape, which ouro-base sets beside corner-shape on every rounded part.
 */
function corners(): Corner[] {
  const native = CSS.supports("corner-shape", "squircle");
  const found: Corner[] = [];
  for (const element of document.body.querySelectorAll("*")) {
    const style = getComputedStyle(element);
    if (style.visibility === "hidden" || style.display === "none") continue;
    const rect = element.getBoundingClientRect();
    if (rect.width < 6 || rect.height < 6 || rect.right <= 0 || rect.bottom <= 0 || rect.left >= innerWidth || rect.top >= innerHeight) continue;
    shapes.forEach((shape, i) => {
      const value = native && !forced ? style.getPropertyValue(shape) : style.getPropertyValue("--corner-shape");
      if (!/squircle|superellipse/.test(value)) return;
      // The fallback draws its corners from the radii squircleCorners() records, and paints a square box under its clip.
      const drawn = forced ? parseFloat(style.getPropertyValue(`--sq-${names[i]}`)) || parseFloat(style.getPropertyValue(radii[i]!)) : parseFloat(style.getPropertyValue(radii[i]!));
      const radius = Math.min(drawn || 0, rect.width / 2, rect.height / 2);
      if (radius < 2) return;
      found.push({ element: describe(element), corner: names[i]!, box: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, radius });
    });
  }
  return found;
}

const calls = {
  /** The stories the page can render, and whether this engine draws corner-shape itself. */
  solidBorders,
  info: () => ({ stories: [...stories.keys()], native: CSS.supports("corner-shape", "squircle"), dpr: devicePixelRatio }),
  /** Renders one story alone in the page, at rest, light, native. */
  async mount(name: string) {
    const Story = stories.get(name);
    if (!Story) throw new Error(`No story ${name}.`);
    root?.unmount();
    for (const portal of [...document.body.children]) if (portal !== host && portal.tagName !== "SCRIPT") portal.remove();
    root = createRoot(host);
    story = name;
    flushSync(() => root!.render(<OuroProvider><div style={{ padding: 24 }}><Story /></div></OuroProvider>));
    await document.fonts.ready;
    await painted();
    return story;
  },
  /**
   * Puts the story in a state, scheme and corner mode, and returns the squircle corners in view and how many controls it has.
   */
  async set(state: CornerState, scheme: "light" | "dark", mode: CornerMode) {
    document.documentElement.classList.toggle("dark", scheme === "dark");
    document.documentElement.style.cssText = "background: var(--background); color: var(--foreground)";
    document.body.style.cssText = "margin: 0; font-family: system-ui, sans-serif";
    const styled = stateCss(css, state);
    sheet.textContent = styled;
    // Each state's first picture starts from a fresh mount, so a story that changes on a timer (Toolbar's autoHide fades it
    // after 3 s) looks the same in both pictures of a pair, however long the pictures before them took on a loaded runner.
    if (state === "disabled" || mode === "own") await calls.mount(story);
    mark(state);
    await settled(state);
    forced = mode === "fallback";
    stopSizing?.();
    stopSizing = undefined;
    if (forced) {
      sheet.textContent = fallbackCss(styled);
      // An app's squircle-boot runs this in an engine without corner-shape; without it a capsule's radius is not capped per axis.
      stopSizing = watchSquircleHosts();
    }
    await settled(state);
    solidBorders();
    await painted();
    return { corners: corners(), controls: document.querySelectorAll("[data-ouro-control]").length };
  },
};

declare global {
  interface Window {
    ouroFeelCalls?: Record<string, (...args: never[]) => unknown>;
  }
}
window.ouroFeelCalls = calls as unknown as Record<string, (...args: never[]) => unknown>;
