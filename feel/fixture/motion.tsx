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
const stories = new Map<string, { Story: ComponentType; play: boolean }>();
for (const [path, module] of Object.entries(modules).sort(([a], [b]) => a.localeCompare(b))) {
  const file = path.replace(/^.*\/([\w-]+)\.stories\.tsx$/, "$1");
  for (const [name, Story] of Object.entries(composeStories(module))) {
    const id = `${file}/${name}`;
    if (stories.has(id)) throw new Error(`Duplicate story ${id}.`);
    const composed = Story as ComponentType & { play?: unknown };
    stories.set(id, { Story: composed, play: typeof composed.play === "function" });
  }
}
for (const [name, Story] of Object.entries(fixtures)) stories.set(name, { Story, play: false });

const host = document.getElementById("root")!;
let root: Root | undefined;
document.addEventListener("click", (event) => (event.target as Element | null)?.closest?.("a[href]") && event.preventDefault());
document.addEventListener("submit", (event) => event.preventDefault());
const frame = () => new Promise<number>((done) => requestAnimationFrame(done));
const selector = "[data-ouro-control], button, a[href], summary, input:not([type=hidden]), select, textarea, [contenteditable=true], [tabindex], [role=button], [role=link], [role=checkbox], [role=radio], [role=switch], [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=option], [role=slider], [role=spinbutton], [role=combobox], [role=separator], [role=treeitem], [role=scrollbar], [role=textbox], [role=searchbox], [data-feel-drag]";

function describe(element: Element): string {
  const parts: string[] = [];
  for (let node: Element | null = element; node && node !== host && node !== document.body; node = node.parentElement) {
    const ouro = node.getAttribute("data-ouro-control");
    const part = node.getAttribute("data-ouro-part");
    const index = node.parentElement ? [...node.parentElement.children].indexOf(node) : 0;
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
    const story = stories.get(name);
    if (!story) throw new Error(`No story ${name}.`);
    root?.unmount();
    for (const portal of [...document.body.children]) if (portal !== host && portal.tagName !== "SCRIPT") portal.remove();
    document.documentElement.style.cssText = "background: var(--background); color: var(--foreground)";
    document.body.style.cssText = "margin: 0; font-family: system-ui, sans-serif";
    root = createRoot(host);
    const Story = story.Story;
    flushSync(() => root!.render(<OuroProvider><div style={{ padding: 24 }}><Story /></div></OuroProvider>));
    await document.fonts.ready;
    await frame();
    await frame();
    const feel = window.ouroFeel;
    if (!feel) throw new Error("Ouro Feel's probe did not load.");
    feel.watchMotion({ case: name });
    return { play: story.play };
  },
  beginFrequent(name: string) {
    const feel = window.ouroFeel;
    if (!feel) throw new Error("Ouro Feel's probe did not load.");
    feel.watchMotion({ case: name, frequent: true });
  },
  targets: () => controls().map(targetInfo),
  async locate(target: string, focus: boolean) {
    const element = controls().find((control) => describe(control) === target);
    if (!element) return undefined;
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
      focused: document.activeElement === element,
      axis: axisOf(element) };
  },
  beginGesture(name: string, target: string) {
    const element = controls().find((control) => describe(control) === target);
    if (!element) return false;
    for (const old of document.querySelectorAll("[data-feel-motion-target]")) old.removeAttribute("data-feel-motion-target");
    element.setAttribute("data-feel-motion-target", "");
    const feel = window.ouroFeel;
    if (!feel) throw new Error("Ouro Feel's probe did not load.");
    feel.watchMotion({ case: name, gesture: "[data-feel-motion-target]", axis: axisOf(element) });
    return true;
  },
  async finish(): Promise<RunResult> {
    const feel = window.ouroFeel;
    if (!feel) throw new Error("Ouro Feel's probe did not load.");
    await frame();
    await frame();
    const settled = !document.getAnimations().some((animation) => animation.effect?.getComputedTiming().iterations !== Infinity && animation.playState !== "finished") && !document.querySelector("[data-ouro-settling]");
    return feel.stopMotion(settled);
  },
};

window.ouroFeelCalls = calls as unknown as Record<string, (...args: never[]) => unknown>;
