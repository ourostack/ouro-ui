import { composeStories, setProjectAnnotations } from "@storybook/react";
import type { ComponentType } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { inject, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { emojiPickerLoad } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-loader";
import { sheetLoad } from "@/registry/ouro/components/ouro/sheet/sheet-loader";
import { OuroProvider } from "@/registry/ouro/lib/ouro/ouro-provider";
import { scrollOwed } from "@/registry/ouro/lib/ouro/scroll-thumb";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { openPopupSelector, popupTriggerSelector } from "@/registry/ouro/lib/ouro/testing/popups";
import { scrollPositions } from "./scroll-rest.ts";
import { storyFileSelected } from "./story-selection.ts";

// Shared by the story accessibility test, the control marker test and the visual test. Stories render
// through Storybook's `composeStories`, so a test sees exactly what Storybook
// shows: the meta's args, the story's args and its render function. The
// styles come from app.css, which the Vitest projects load (vitest.config.ts), as .storybook/preview.tsx does.
//
// A control the story renders itself, which is no Ouro component (an Open button beside the
// component, a plain input standing in for an app's form), carries `data-test-harness`, so the
// control marker test (test/controls.test.tsx) leaves it out. The attribute goes on that control
// only: never on the story host or anything around an Ouro component.

// No project annotations beyond React's own: the preview's only parameters (layout,
// the a11y addon's mode) configure Storybook's UI, which these tests do not render.
setProjectAnnotations([]);

/** Every `*.stories.tsx` module, found by path: registry/ (the stories each item ships) and stories/ (repository-only references). */
const storyModules = import.meta.glob<Parameters<typeof composeStories>[0]>(["../registry/**/*.stories.tsx", "../stories/**/*.stories.tsx"], { eager: true });

/** `text-field` to `TextField`. */
const pascal = (stem: string) => stem.replace(/(^|-)([a-z])/g, (_, _dash: string, letter: string) => letter.toUpperCase());

/** A story file's key: its file name in PascalCase. */
function pascalName(path: string): string {
  return pascal(path.replace(/^.*\/([\w-]+)\.stories\.tsx$/, "$1"));
}

/** Every story file, composed, by its file name in PascalCase (`SheetFeel` is stories/reference/sheet-feel.stories.tsx). */
export const storyFiles: Record<string, Record<string, ComposedStory>> = {};
const storyPaths = new Map<string, string>();
for (const [path, module] of Object.entries(storyModules).sort(([a], [b]) => (pascalName(a) < pascalName(b) ? -1 : 1))) {
  const key = pascalName(path);
  // Story ids are `File/Story`, so two files with the same name would collide.
  if (storyPaths.has(key)) throw new Error(`${path} and ${storyPaths.get(key)} are both ${key} stories: rename one file`);
  storyPaths.set(key, path);
  storyFiles[key] = composeStories(module) as Record<string, ComposedStory>;
}

/**
 * What the shared tests read from a story's `parameters`:
 *
 * - `mode`: which of its component's `modes` (component.json) the story renders, when it is not
 *   the first. `pnpm controls:matrix` reads it from the story file, so it is a string literal.
 * - `plainOpeners`: the accessible names of buttons that open an overlay but are not Base UI
 *   triggers (a controlled story opens from a plain button). Base UI triggers are found by their
 *   `aria-haspopup` attribute.
 * - `openShortcut`: the keys that open an overlay no button opens, in `userEvent.keyboard`
 *   syntax (`"{Meta>}k{/Meta}"` holds Meta while pressing K).
 * - `screenshot`: the story is a screenshot subject (test/screenshots.visual.test.tsx), under
 *   this baseline name, with its overlay open when `open` is set, or with its first control
 *   focused from the keyboard when `focus` is set (which shows a Tooltip or HoverCard), and
 *   with one more shot under forced colours, light, at each width, when `forcedColors` is set.
 * - `conformance`: what the conformance matrix (test/conformance/, `pnpm conformance`) must
 *   know about the story that it cannot see: see `ConformanceParameters`.
 */
export interface OuroStoryParameters {
  plainOpeners?: string[];
  openShortcut?: string;
  screenshot?: { name: string; open?: boolean; focus?: boolean; forcedColors?: boolean; webkit?: boolean };
  mode?: string;
  /** Storybook's layout: the frame Ouro check gives the story (`fullscreen` none, the others 1rem of padding). */
  layout?: string;
  /** Hold a continuously updating story's intervals while checking its shown state: Ouro check, and Ouro Feel's motion sweep once it waits for the story to rest. */
  ouroCheck?: { holdIntervals?: boolean };
  conformance?: ConformanceParameters;
}

/**
 * A story's declarations for the conformance matrix (docs/guides/conformance.md). Each one is an
 * exception the story states on purpose, with its reason, so a check never has to guess.
 */
export interface ConformanceParameters {
  /**
   * Controls whose action deliberately takes focus out of the page (a link that leaves it),
   * mapped to why. Each is named by its component and part markers and its accessible name,
   * `"<data-ouro-control>/<data-ouro-part> <name>"` (`"unmarked/?"` for a story's own control),
   * so the declaration covers that one control. Focus landing on `<body>` after any other action
   * fails, and so does a declared control whose action keeps focus, or that is there at neither
   * width, so the declaration never goes stale. A pull request that adds one names it in its description (scripts/conformance-exemptions.mjs).
   */
  focusExit?: Record<string, string>;
  /**
   * Controls that open a popup whose choices are not all offered again once one is chosen (a prompt shown once, a
   * choice that uses up the others), mapped to why. Each is named as in `focusExit`. Any other popup fails when a
   * choice left something unused in it and none of that comes back once its control is pressed again, or when that
   * control can't be used again. A declared control fails when everything comes back, when the run ends before it
   * could show that, when no choice closes what it opens, and when no control has the name. A control shown at one
   * width only is judged there. A pull request that adds one names it in its description
   * (scripts/conformance-exemptions.mjs).
   */
  notOfferedAgain?: Record<string, string>;
  /**
   * Controls, by accessible name, mapped to the text one action on them must announce through a
   * live region exactly once.
   */
  announces?: Record<string, string>;
  /**
   * Controls, by accessible name, mapped to words of the development message using them must print
   * (a confirmation whose action the story makes fail). Any other message still fails the story.
   */
  logs?: Record<string, string>;
  /**
   * Why the story cannot render on a server (it portals during its first render, as a
   * repository-only reference does), so its hydration is not checked. The check fails once the
   * story does render on a server, so the declaration never outlives its reason. A pull request
   * that adds one names the story in its description (scripts/conformance-exemptions.mjs).
   */
  clientOnly?: string;
  /**
   * Why the story opens a modal onto a loading or error body on purpose, so Ouro Feel's modal-body check
   * (feel/checks/modal-body.ts) does not read the placeholder as a fault. An empty body still fails.
   */
  placeholderBody?: string;
}

export type ComposedStory = ComponentType & {
  parameters?: OuroStoryParameters;
  /** The story's play function, which brings it to the state it shows (a discard prompt, chosen files). */
  play?: (context?: { canvasElement?: HTMLElement }) => Promise<void>;
};

/** One story, by `Component/StoryExport` id. Throws when there is none. */
export function story(id: string): ComposedStory {
  const [file = "", name = ""] = id.split("/");
  const found = storyFiles[file]?.[name];
  if (!found) throw new Error(`no story ${id}`);
  return found;
}

export interface StoryEntry {
  /** `Component/StoryExport`, for test names. */
  id: string;
  Story: ComponentType;
  parameters: OuroStoryParameters;
}

export const stories: StoryEntry[] = Object.entries(storyFiles).flatMap(([file, composed]) =>
  Object.entries(composed).map(([name, Story]) => ({ id: `${file}/${name}`, Story, parameters: Story.parameters ?? {} })),
);

declare module "vitest" {
  export interface ProvidedContext {
    /** OURO_STORIES, from vitest.config.ts: see `selectedStories`. */
    ouroStories: string | null;
    /** The host's `process.platform`, from vitest.config.ts: the story guard judges text-wrap rules on Linux only. */
    hostPlatform: string;
  }
}

/**
 * The component folders a pull request's reduced run selected (scripts/test-impact.mjs passes them
 * comma-separated in OURO_STORIES, maybe none), or null for every folder.
 */
const selectedFolders = ((value) => (value === null ? null : new Set(value.split(",").filter(Boolean))))(inject("ouroStories"));

/** Whether the shared suites render this story (`Component/StoryExport`) in this run: see `selectedStories` and test/story-selection.ts. */
export function storySelected(id: string): boolean {
  return storyFileSelected(storyPaths.get(id.split("/")[0] ?? "") ?? "", selectedFolders);
}

/** The folder of each component stem, from the component.json manifests. */
const stemFolders = new Map(
  Object.entries(import.meta.glob<{ components: string[] }>("../registry/ouro/components/ouro/*/component.json", { eager: true, import: "default" })).flatMap(([path, manifest]) =>
    manifest.components.map((stem) => [stem, path.split("/").at(-2)!] as const),
  ),
);

/** Whether the shared suites render this component stem's subjects (its docs demo) in this run: see `selectedStories`. */
export function stemSelected(stem: string): boolean {
  const folder = stemFolders.get(stem);
  return selectedFolders === null || (folder !== undefined && selectedFolders.has(folder));
}

/**
 * The stories the shared suites that render every story (axe, margins, control markers, theme
 * tokens, text size, the theme fixtures) iterate: every story, except on a pull request's
 * reduced run, which renders the selected component folders' stories and the reference stories. `stories`,
 * `storyFiles` and `story()` always hold every story, for the checks that look one up by id.
 */
export const selectedStories: StoryEntry[] = stories.filter((entry) => storySelected(entry.id));

const roots = new Set<Root>();
const mounted: Element[] = [];

/** How many times the stories on the page have been cleared away. */
let cleared = 0;
/**
 * Marks whose turn on the page it is: the function it returns says whether nothing has been cleaned up since. A check
 * whose test runs out of time keeps running, over the next test's story (#7805, #7836), so a check takes a turn before
 * it renders its story and, before each step that touches the page, stops once the turn is over.
 */
export function storyTurn(): () => boolean {
  const mine = cleared;
  return () => cleared === mine;
}

/** The checks still running, by what each is called. */
const running = new Map<Promise<void>, string>();
/** A timer no test fakes: a check that runs out of time during a press leaves the page's own faked. */
const startTimer: (done: () => void, ms: number) => void = window.setTimeout.bind(window);

/**
 * Runs a check of one story in a turn of its own. `cleanupStories` waits for it to stop, so a check whose test ran out
 * of time never meets the next test's story. A check that cleans up between stories itself would wait for itself: wrap
 * its check of each story instead.
 */
export function storyRun<T>(name: string, check: (current: () => boolean) => Promise<T>): Promise<T> {
  const run = check(storyTurn());
  const ended = run.then(() => {}, () => {}).then(() => void running.delete(ended));
  running.set(ended, name);
  return run;
}

/** Resolves once no check is running. Throws, naming them, when some still are after `limit` ms, and waits for those no more. */
export async function runsEnded(limit: number): Promise<void> {
  const end = performance.now() + limit;
  while (running.size > 0) {
    const left = end - performance.now();
    if (left <= 0) {
      const names = [...running.values()].join(", ");
      running.clear();
      throw new Error(`still running ${limit} ms after its test ended, so it can reach the next test's story: ${names}`);
    }
    await Promise.race([Promise.all(running.keys()), new Promise<void>((resolve) => startTimer(resolve, left))]);
  }
}

/**
 * Switches the page between light and dark the way an app does with shadcn's
 * convention: the `.dark` class on `<html>`. `cleanupStories` switches back to light.
 */
export function setScheme(scheme: "light" | "dark"): void {
  document.documentElement.classList.toggle("dark", scheme === "dark");
  // Resolve styles now: WebKit otherwise styles a native <select> rendered next, and its
  // ancestors, with the previous scheme's variables.
  void getComputedStyle(document.documentElement).color;
}

/**
 * Where popups render, as an app sets it: inside the page's `<main>`, whether the harness's or
 * a page layout's own, and at the end of `<body>` on a page without one.
 */
const pageMain = {
  get current(): HTMLElement | null {
    return document.querySelector("main");
  },
};

let lastAct: Promise<unknown> | undefined;
/**
 * `act`, once the one before it has ended. A page cleared while a check was still rendering would overlap that render's
 * `act`, and React then draws nothing more in the file. A render still going after 5 s is overlapped all the same, since
 * only the clearing can end one that never would.
 */
async function actInTurn(callback: () => unknown, timer = startTimer): Promise<void> {
  const before = lastAct;
  const turn = (async () => {
    if (before) await Promise.race([before, new Promise<void>((resolve) => timer(resolve, 5_000))]);
    await act(callback);
  })();
  const ended = turn.catch(() => {}).then(() => {
    if (lastAct === ended) lastAct = undefined;
  });
  lastAct = ended;
  await turn;
}

/** A story inside the OuroProvider an app wraps its pages in. */
const inPage = (Story: ComponentType) => (
  <OuroProvider portalContainer={pageMain}>
    <Story />
  </OuroProvider>
);

/** Renders a story into the page. */
export async function renderStory(Story: ComponentType): Promise<HTMLElement> {
  const host = document.createElement("div");
  host.dataset["storyHost"] = "";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.add(root);
  await actInTurn(async () => root.render(inPage(Story)));
  // A play function brings the story to the state it shows, as Storybook runs it after rendering.
  await (Story as ComposedStory).play?.({ canvasElement: host });
  return host;
}

/**
 * Renders a story as its first commit, synchronously and before any effect or frame has run, so a test reads what the
 * first frame draws. Its play function does not run: a first frame is what the story mounts with.
 */
export function renderStoryFirstCommit(Story: ComponentType): HTMLElement {
  const host = document.createElement("div");
  host.dataset["storyHost"] = "";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.add(root);
  flushSync(() => root.render(inPage(Story)));
  return host;
}

/**
 * Renders a story as an app's page shows it, for the accessibility gate: inside the page's
 * `<main>`, under the page's `<h1>` and a section's `<h2>`, so the page-structure rules (every piece of content in a
 * landmark, one main, a level-one heading) judge the component as an app places it. A story that
 * renders the page's `<main>` itself (a page layout) renders on its own.
 */
export async function renderStoryPage(Story: ComponentType): Promise<HTMLElement> {
  const main = document.createElement("main");
  main.dataset["storyPage"] = "";
  // The page's heading and a section's: components' headings default to level 3, one below a section's.
  for (const [level, text] of [["h1", "Story"], ["h2", "Section"]] as const) {
    const heading = document.createElement(level);
    heading.textContent = text;
    heading.setAttribute("style", "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0");
    main.append(heading);
  }
  document.body.append(main);
  mounted.push(main);
  const host = document.createElement("div");
  host.dataset["storyHost"] = "";
  main.append(host);
  const root = createRoot(host);
  roots.add(root);
  await actInTurn(async () => root.render(inPage(Story)));
  if (host.querySelector('main, [role="main"]')) {
    // A page layout renders the page's own main: render it on its own, as an app's page would.
    await actInTurn(async () => root.unmount());
    roots.delete(root);
    main.remove();
    return renderStory(Story);
  }
  await (Story as ComposedStory).play?.({ canvasElement: host });
  return host;
}

async function clearPage(timer = startTimer): Promise<void> {
  const going = [...roots];
  roots.clear();
  await actInTurn(async () => going.forEach((root) => root.unmount()), timer);
  for (const node of mounted.splice(0)) node.remove();
  setScheme("light");
}

/**
 * Unmounts every rendered story and switches back to light, once each check still running on them (`storyRun`) has
 * stopped. A check that never stops is named after `limit` ms. `timer` starts the wait for a story still being drawn.
 */
export async function endStories(limit = 20_000, timer = startTimer): Promise<void> {
  cleared++;
  await clearPage(timer);
  if (running.size === 0) return;
  try {
    await runsEnded(limit);
  } finally {
    // A check stopped between rendering its story and its next look at the turn left that story here.
    await clearPage();
  }
}

/** `endStories` as a test hook, with a wait shorter than a hook's 30 seconds. */
export const cleanupStories = (): Promise<void> => endStories();

/** Whether an element is rendered and visible (not `display: none` or `visibility: hidden`). */
export function isVisible(element: Element): boolean {
  return element.checkVisibility({ visibilityProperty: true });
}

/** The text of the elements an `aria-labelledby` list names. */
function labelledBy(element: Element): string {
  const ids = element.getAttribute("aria-labelledby")?.split(/\s+/).filter(Boolean) ?? [];
  return ids
    .map((id) => element.ownerDocument.getElementById(id)?.textContent?.trim() ?? "")
    .filter(Boolean)
    .join(" ");
}

/** An element's accessible name, as far as these tests need it. */
export function accessibleName(element: HTMLElement): string {
  return (
    labelledBy(element) ||
    element.getAttribute("aria-label")?.trim() ||
    (element as HTMLInputElement).labels?.[0]?.textContent?.trim() ||
    element.getAttribute("placeholder")?.trim() ||
    element.getAttribute("name") ||
    element.textContent?.trim() ||
    element.getAttribute("title") ||
    ""
  );
}

/** Something that opens an overlay: a trigger or plain button to click, or a shortcut to press. */
export interface Opener {
  /** The trigger's accessible name, or the shortcut's keys. */
  name: string;
  open: () => Promise<void>;
  /** The trigger or plain button `open` clicks; absent for a shortcut and for a trigger opened from the keyboard. */
  element?: HTMLElement;
  /** The trigger or plain button, however `open` reaches it; absent for a shortcut. */
  trigger?: HTMLElement;
}

/** Whether a trigger is there for screen readers and the keyboard only: clipped to a pixel, so no tap or click can land on it. */
function clipped(element: HTMLElement): boolean {
  // Tailwind's `sr-only` on the trigger or its wrapper: a 1px box with its contents clipped away.
  // A narrow but unclipped trigger (a combobox input that grows as you type) is still clicked.
  const srOnly = (node: HTMLElement) => {
    const box = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return box.width <= 1 && box.height <= 1 && (style.clip !== "auto" || style.clipPath !== "none");
  };
  return srOnly(element) || (element.parentElement !== null && srOnly(element.parentElement));
}

/** The opener a press was aimed at left the page before the press, so the page has built another in its place. */
export class OpenerGoneError extends Error {}

let clickId = 0;
// Each test file loads its own copy of this module into a reused Playwright page: scoping the test id per module
// ensures a click abandoned when an opener left the page mid-press (OpenerGoneError) can never match a later file's
// `ouro-opener-N` in the same page (#5738, #5924, #5943).
const clickScope = Array.from(crypto.getRandomValues(new Uint32Array(2)), (n) => n.toString(36)).join("");
/** Where clickExactly writes what it does while an openOverlay keeps its log (#5738: who sent a second press). */
let pressNote: ((text: string) => void) | undefined;
/**
 * Clicks this element and no other. Clicking the element itself has vitest name it by a selector it makes up, which can match
 * a hidden copy too (a menu button named "Menu" and the Navbar's sheet, built hidden ahead of the press and named "Menu" by
 * its title): an id of its own for the click cannot.
 */
async function clickExactly(element: HTMLElement): Promise<void> {
  clickId += 1;
  const id = `ouro-opener-${clickScope}-${clickId}`;
  pressNote?.(`clickExactly #${clickId} called on ${element.getAttribute("aria-label") ?? element.localName}`);
  // A test id the story gave the opener is put back after the click.
  const own = element.getAttribute("data-testid");
  element.setAttribute("data-testid", id);
  try {
    // The click lands at a point measured now: a late font or layout shift would move the trigger from under it,
    // and the press would open nothing. Press only once the box has held still across two frames.
    await document.fonts.ready;
    const still = async () => {
      let last = "";
      await vi.waitFor(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const { left, top, width, height } = element.getBoundingClientRect();
        const now = [left, top, width, height].join();
        const held = now === last;
        last = now;
        if (!held) throw new Error("the opener is still moving");
      }, waitOptions);
      // A node a re-render replaced would carry the click's test id where no click can find it, and Playwright would wait out
      // its whole timeout for it (Combobox/PhoneTags, #5485): name it at once, so the caller finds the opener again.
      if (!element.isConnected) throw new OpenerGoneError("the opener left the page before it was pressed");
    };
    // The center, or else the first point of a grid over the box that reaches the element: a phone's
    // Combobox field holds chips whose remove buttons can cover its center.
    const hittable = () => {
      const box = element.getBoundingClientRect();
      const reaches = (point: { x: number; y: number }) => {
        const hit = element.ownerDocument.elementFromPoint(box.left + point.x, box.top + point.y);
        return hit !== null && element.contains(hit);
      };
      const points = [{ x: box.width / 2, y: box.height / 2 }];
      for (let row = 1; row < 6; row += 1) for (let column = 1; column < 10; column += 1) points.push({ x: (box.width * column) / 10, y: (box.height * row) / 6 });
      return points.find(reaches);
    };
    await still();
    let target = hittable();
    if (target === undefined) {
      // Centered when no point of it is hittable where it is, so the press does not have the browser scroll it: that scroll can
      // leave a trigger under a sticky header (TimeGrid's day header, #5465), where the press waits for a hit it never gets.
      // Only then: scrolling an already hittable bar's whole box into view can hide that pointer-revealed bar.
      element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      await still();
      target = hittable();
    }
    let position: { x: number; y: number } | undefined;
    if (target !== undefined) {
      const style = getComputedStyle(element);
      position = { x: target.x - Number.parseFloat(style.borderLeftWidth), y: target.y - Number.parseFloat(style.borderTopWidth) };
    }
    // The press is a round trip to Playwright. A re-render that replaces the node meanwhile (the sheet's code arriving swaps a
    // phone Combobox's input) leaves the click's id on no element, and the press would wait out its whole timeout (#5579).
    // So the press races the opener leaving the page before any pointer reached it, and names it gone at once; an opener
    // its own press removes (a trigger the overlay replaces) was reached first, so it is never pressed twice.
    let reached = false;
    const reach = () => (reached = true);
    element.addEventListener("pointerdown", reach, { capture: true });
    // The press is sent once, yet WebKit's log has shown a second pointer sequence 60 ms after the first (#5654): it landed on the
    // backdrop the first press had just opened and closed the overlay. Once the opener has been clicked, a press elsewhere is dropped.
    let clicked = false;
    const click = () => (clicked = true);
    element.addEventListener("click", click, { capture: true });
    const dropSecond = (event: Event) => {
      if (clicked && !element.contains(event.target as Node)) {
        event.stopImmediatePropagation();
        event.preventDefault();
        pressNote?.(`clickExactly #${clickId} dropped a second ${event.type} on ${(event.target as Element).localName}`);
      }
    };
    const kinds = ["pointerdown", "mousedown", "pointerup", "mouseup", "click"];
    for (const kind of kinds) window.addEventListener(kind, dropSecond, { capture: true });
    let stop = () => {};
    const gone = new Promise<never>((_, reject) => {
      const observer = new MutationObserver(() => {
        if (!reached && !element.isConnected) reject(new OpenerGoneError("the opener left the page while it was pressed"));
      });
      observer.observe(element.ownerDocument, { childList: true, subtree: true });
      stop = () => observer.disconnect();
    });
    pressNote?.(`clickExactly #${clickId} sends its press at ${position === undefined ? "the center" : `${Math.round(position.x)},${Math.round(position.y)}`}`);
    if (target !== undefined) {
      const box = element.getBoundingClientRect();
      const at = element.ownerDocument.elementFromPoint(box.left + target.x, box.top + target.y);
      pressNote?.(`clickExactly #${clickId} finds at that point ${at === null ? "nothing" : element.contains(at) ? "the opener" : `<${at.localName}${at.getAttribute("data-ouro") ? ` data-ouro="${at.getAttribute("data-ouro")}"` : ""}>`}`);
    }
    // A Base UI Select opens its list over the trigger on mousedown and enables mouseup item selection
    // after 400 ms (`SELECTED_DELAY`). On a loaded WebKit runner Playwright's press-to-release round trip
    // can exceed 400 ms (#6057), so the release lands on the option under the pointer and closes the list.
    // Hold `setTimeout`/`clearTimeout` across the press while flushing 0 ms timers on a macrotask right
    // after mousedown, so Base UI's 0 ms focus/mouseup-guard timers run before mouseup and the 400 ms
    // release window stays closed until the click resolves.
    const holdClock = !vi.isFakeTimers() && element.matches('[data-slot="select-trigger"], [role="combobox"][aria-haspopup="listbox"]:not(input)');
    const channel = holdClock ? new MessageChannel() : undefined;
    const flushZero = () => {
      if (vi.isFakeTimers()) vi.advanceTimersByTime(0);
    };
    const scheduleFlushZero = () => channel?.port1.postMessage(null);
    if (channel) {
      channel.port2.onmessage = flushZero;
      element.addEventListener("mousedown", scheduleFlushZero, { capture: true });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    }
    try {
      const press = userEvent.click(page.getByTestId(id), position === undefined ? { timeout: waitOptions.timeout } : { position, timeout: waitOptions.timeout });
      // Whichever loses the race settles unobserved: the press aimed at a node that is gone times out with nothing to click.
      press.catch(() => {});
      gone.catch(() => {});
      await Promise.race([press, gone]);
      pressNote?.(`clickExactly #${clickId} press resolved`);
    } catch (error) {
      if (position !== undefined || error instanceof OpenerGoneError) throw error;
      // A press on a covered opener would wait out the test's whole timeout: fail sooner, naming what covers it.
      const box = element.getBoundingClientRect();
      const cover = element.ownerDocument.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      const named = cover === null ? "nothing" : `<${cover.localName}${cover.className ? ` class="${String(cover.className)}"` : ""}${cover.getAttribute("data-ouro") ? ` data-ouro="${cover.getAttribute("data-ouro")}"` : ""}>`;
      throw new Error(`the opener ${accessibleName(element)} is covered at every point tried; at its center is ${named}`, { cause: error });
    } finally {
      if (channel) {
        element.removeEventListener("mousedown", scheduleFlushZero, { capture: true });
        channel.port1.close();
        channel.port2.close();
        try {
          await actInTurn(async () => {
            if (vi.isFakeTimers()) vi.advanceTimersByTime(0);
          });
        } finally {
          // The page can set a 0 ms timer while that `act` is awaited, as Select does to open its list where the browser has
          // no `scheduler.postTask` (WebKit). Restoring the clock drops what is still waiting, so run it in the same step.
          if (vi.isFakeTimers()) vi.advanceTimersByTime(0);
          vi.useRealTimers();
        }
      }
      stop();
      element.removeEventListener("pointerdown", reach, { capture: true });
      element.removeEventListener("click", click, { capture: true });
      for (const kind of kinds) window.removeEventListener(kind, dropSecond, { capture: true });
    }
  } finally {
    if (own === null) element.removeAttribute("data-testid");
    else element.setAttribute("data-testid", own);
  }
}

/** Opens a trigger the way its only users do: focus, then Enter. */
async function openFromKeyboard(element: HTMLElement): Promise<void> {
  if (!element.isConnected) throw new OpenerGoneError("the opener left the page before it was pressed");
  element.focus();
  await userEvent.keyboard("{Enter}");
}

/**
 * What opens an overlay in a story: the visible, enabled Base UI triggers (`aria-haspopup`) in
 * the scope (clicked, or opened from the keyboard when clipped to a pixel for screen readers,
 * as SwipeActions' actions button is on a phone), then, at the top level, the plain openers by
 * accessible name and the shortcut. A disabled trigger (a disabled Select in a states story)
 * opens nothing, so it is left out, and so is an expanded one, whose popup is already open (a
 * combobox input over its inline list), or one inside a closing `[data-ending-style]` bar or
 * overlay that is fading out to unmount (#5935). At the top level the scope also takes the component
 * roots a story keeps in a portal of their own while nothing is open (X-ray's bar), which are
 * part of what it shows; an overlay's portals (`*-portal`) are not.
 * Throws when a plain opener is missing.
 */
export function overlayOpeners(
  id: string,
  scope: HTMLElement | ParentNode[],
  parameters: OuroStoryParameters = story(id).parameters ?? {},
  top = true,
): Opener[] {
  const roots = [...(Array.isArray(scope) ? scope : [scope]), ...(top ? [...document.querySelectorAll<HTMLElement>('body > [data-ouro]:not([data-ouro$="-portal"])')] : [])];
  const triggers = [...new Set(roots.flatMap((root) => [...root.querySelectorAll<HTMLElement>(popupTriggerSelector)]))]
    .filter((element) => !element.matches(':disabled, [aria-disabled="true"], [data-disabled]') && !element.closest("[data-ending-style]") && isVisible(element))
    .map((element) =>
      // A trigger that lets taps through until shown (a message's action bar on a touch screen) is opened from the keyboard too.
      clipped(element) || getComputedStyle(element).pointerEvents === "none"
        ? { name: accessibleName(element), open: () => openFromKeyboard(element), trigger: element }
        : { name: accessibleName(element), open: () => clickExactly(element), element, trigger: element },
    );
  if (!top) return triggers;
  const plain = (parameters.plainOpeners ?? []).map((label) => {
    const button = roots.flatMap((root) => [...root.querySelectorAll<HTMLElement>("button")]).find((item) => accessibleName(item) === label);
    if (!button) throw new Error(`${id}: no button named "${label}" (parameters.plainOpeners)`);
    return { name: label, open: () => clickExactly(button), element: button, trigger: button };
  });
  const shortcut = parameters.openShortcut;
  return [...triggers, ...plain, ...(shortcut ? [{ name: shortcut, open: () => userEvent.keyboard(shortcut) }] : [])];
}

/**
 * Opens an overlay a check listed, and resolves to its popup, or to nothing once the turn is over. The page can replace
 * an opener between the listing and the press (a rail re-partitions as fonts settle, a list draws its rows again): it
 * is then found again in a fresh `list`, by name and, among openers that share it, by which of them it was in `listed`.
 * While there are more or fewer of that name than before, which one it was can't be told, so none is pressed in its
 * place, and it fails when that lasts as long as `wait` allows, counted from when the opener was first found gone.
 */
export async function openListed(opener: Opener, listed: Opener[], list: () => Opener[], current: () => boolean, wait = waitOptions): Promise<HTMLElement | undefined> {
  const named = (openers: Opener[]) => openers.filter(({ name }) => name === opener.name);
  const before = named(listed);
  let until: number | undefined;
  for (let pressed = opener; current(); ) {
    try {
      return await openOverlay(pressed);
    } catch (error) {
      if (!current()) return undefined;
      if (!(error instanceof OpenerGoneError)) throw error;
      until ??= Date.now() + wait.timeout;
      if (Date.now() > until) throw error;
      await vi.waitFor(() => {
        if (!current()) return;
        const now = named(list());
        if (now.length !== before.length) throw new Error(`"${opener.name}" is no longer there to open: ${before.length} had that name, now ${now.length}`);
        const fresh = now.filter(({ trigger }) => !before.some((known) => known.trigger === trigger));
        pressed = fresh.length === 1 ? fresh[0]! : now[before.indexOf(opener)]!;
      }, wait);
    }
  }
  return undefined;
}

/** Resolves once every finite animation and transition in the document has finished, or the story it began on has gone. */
export async function settle(): Promise<void> {
  const current = storyTurn();
  // A Navbar whose menu button shows builds its sheet, hidden, once the page is idle, in a transition no animation waits
  // for: scanned before it lands, the page changed under axe (heading-order undecided, StackedLayout/Reader at 390 px).
  // Only a shown button counts: at a desktop width the button is in the markup too, hidden, and builds no sheet.
  await vi.waitFor(() => {
    const menus = [...document.querySelectorAll("[data-ouro-navbar-menu]")].filter((menu) => menu.getClientRects().length > 0).length;
    if (document.querySelectorAll('[data-ouro="sheet"]').length < menus) throw new Error("a Navbar's sheet is not built yet");
  }, waitOptions);
  // A reply that types itself in (Markdown/Streaming) changes the page on a timer, so a scan that reads it part way finds
  // the heading list changing under it (heading-order undecided, #4683): the page is settled once the reply has ended.
  await vi.waitFor(() => {
    if (document.querySelector('[data-ouro="markdown"][aria-busy="true"]')) throw new Error("a reply is still streaming in");
  }, waitOptions);
  // One quiet check is not enough: a fade that begins a frame after it was scanned mid-way (#1303), so
  // the page must read as quiet twice in a row.
  let quiet = 0;
  let before = scrollPositions();
  // A smooth scroll takes real time and a round is only a frame or two now that animations are finished, not waited out:
  // rounds that only watched a scroll move do not count toward the limit (the scroll ends on its own).
  for (let round = 0, scrolling = 0; round < 20 && scrolling < 600; ) {
    // On a phone a picker draws as the popup until the sheet's code arrives, then draws its field again in the sheet's
    // form, a new node: a press aimed at the field the page had before finds nothing to click (#5541). The page has
    // settled only once the code it asked for is here. A failed load leaves the popup, which is settled too. An open
    // EmojiPicker draws nothing until its own code is here (#3898).
    for (const load of [emojiPickerLoad(), sheetLoad()]) await load?.catch(() => undefined);
    // A surface whose first scroll is still to come (MessageList waiting for its find layer to load and bring its match into
    // view) has not settled yet: reading or dragging it before that scroll lands sees its unopened end, or catches the scroll
    // mid-gesture (#6039).
    await vi.waitFor(() => {
      if (document.querySelector(`[${scrollOwed}]`)) throw new Error("a surface still owes its first scroll");
    }, waitOptions);
    // Base UI clears the starting style in a deferred React update. Before that
    // commit a sheet is offscreen but has no running transition to await, and a toast (which has
    // no data-open) is still drawn in its starting colours: axe read one at 4.11:1 mid-fade (#3934).
    await vi.waitFor(() => {
      if (document.querySelector("[data-starting-style]")) throw new Error("an overlay still has its starting style");
    }, waitOptions);
    await (quiet === 0
      ? new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      : new Promise((resolve) => requestAnimationFrame(resolve)));
    // A pending animation has not started yet: it is unfinished too.
    if (!current()) return;
    const unsettled = document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity && (animation.playState === "running" || animation.pending));
    // A scroll made by code is no animation: a find's smooth scroll ends, then a Jump to latest pill fades in (#3913, #3918).
    const after = scrollPositions();
    const scrolled = after !== before;
    before = after;
    if (scrolled && unsettled.length === 0) scrolling++;
    else round++;
    if (unsettled.length === 0 && !scrolled && !document.querySelector("[data-starting-style]") && !document.querySelector(`[${scrollOwed}]`)) {
      if (++quiet === 2) return;
      continue;
    }
    quiet = 0;
    // Drive each to its end state instead of waiting its duration out on the wall clock: a loaded runner stretches
    // that wait (4.6x on Lightbox/MosaicWithMore, #5652), while what is read after is the same final state.
    for (const animation of unsettled) {
      try {
        animation.finish();
      } catch {
        // Cannot finish (it was cancelled in the meantime): the next round reads the page again.
      }
    }
    await Promise.all(unsettled.map((animation) => animation.finished.catch(() => undefined)));
  }
  throw new Error("animations did not settle");
}

/** How long an overlay may take to open or close on a loaded CI runner. */
export const waitOptions = { timeout: 10_000, interval: 20 };

/** The open overlay's popup (Dialog, ConfirmDialog or Sheet, in either presentation, a list's popup, or a NavigationMenu panel). */
export function openPopup(): HTMLElement | null {
  return document.querySelector<HTMLElement>(openPopupSelector);
}

/** Uses an opener and waits for its overlay to finish opening. */
export async function openOverlay(opener: Opener): Promise<HTMLElement> {
  const popup = await pressOpener(opener);
  await settle();
  return popup;
}

/**
 * Uses an opener and waits for its popup to show, still opening; a failed press carries what it did. Fails at once when
 * its story is cleaned up meanwhile, since nothing can open then and `cleanupStories` waits for the check to stop.
 */
export async function pressOpener(opener: Opener): Promise<HTMLElement> {
  const current = storyTurn();
  // What the press did, kept quietly and written into the error only when no overlay opens (#5654, a WebKit press that
  // sometimes opens nothing): the events it sent, how the opener, focus and the page stood, and what is drawn as a popup.
  const log: string[] = [];
  const started = performance.now();
  const kinds = ["pointermove", "pointerdown", "mousedown", "pointerup", "mouseup", "click", "pointercancel", "dragstart", "dragend", "focusin", "focusout", "keydown"];
  const note = (event: Event) => {
    const target = event.target instanceof Element ? event.target : null;
    log.push(`${(performance.now() - started).toFixed(0)}ms ${event.type} ${target?.tagName ?? "?"}${target?.getAttribute("aria-label") ? `[${target.getAttribute("aria-label")}]` : ""}${target?.isConnected === false ? " (detached)" : ""}`);
  };
  const expanded = new MutationObserver((records) => {
    for (const record of records) log.push(`${(performance.now() - started).toFixed(0)}ms aria-expanded=${(record.target as Element).getAttribute("aria-expanded")} on ${(record.target as Element).getAttribute("aria-label") ?? (record.target as Element).tagName}`);
  });
  // A popup already open when the press starts, and each one that opens or comes into the page while it runs: a press Playwright
  // finds covered before it sends anything was met by a dialog no step of this press opened (#5924).
  const popupName = (node: Element) => `${node.getAttribute("data-ouro") ?? node.getAttribute("role") ?? node.localName}${node.getAttribute("aria-label") ? `[${node.getAttribute("aria-label")}]` : ""}`;
  const shown = [...document.querySelectorAll(openPopupSelector)];
  if (shown.length > 0) log.push(`0ms already open: ${shown.map(popupName).join(", ")}`);
  const popups = new MutationObserver((records) => {
    for (const record of records) {
      const opened = record.type === "attributes" ? [record.target as Element].filter((node) => node.hasAttribute("data-open")) : [...record.addedNodes].filter((node): node is Element => node instanceof Element && node.matches(`${openPopupSelector}, [data-base-ui-portal]`));
      for (const node of opened) log.push(`${(performance.now() - started).toFixed(0)}ms ${record.type === "attributes" ? "opens" : "joins the page"}: ${popupName(node)}`);
    }
  });
  // A rail's list (NavigationRail) the opener sits in: its size and its entries' heights when the press starts, and again whenever an entry leaves or joins it, since its fit decides what sits under More.
  const rail = (opener.trigger ?? opener.element)?.closest("ul") ?? null;
  const railState = () => (rail ? `list ${rail.clientWidth}x${rail.clientHeight} entries ${[...rail.children].map((child) => `${(child as HTMLElement).dataset.ouroNavigationRailEntry}:${(child as HTMLElement).offsetHeight}`).join(",")}` : "none");
  if (rail) log.push(`0ms rail ${railState()}`);
  const railChanges = new MutationObserver((records) => {
    for (const record of records) if (record.removedNodes.length + record.addedNodes.length > 0) log.push(`${(performance.now() - started).toFixed(0)}ms rail entries -${record.removedNodes.length} +${record.addedNodes.length}; now ${railState()}`);
  });
  if (rail) railChanges.observe(rail, { childList: true });
  for (const kind of kinds) document.addEventListener(kind, note, true);
  pressNote = (text) => log.push(`${(performance.now() - started).toFixed(0)}ms ${text}`);
  expanded.observe(document.body, { attributes: true, subtree: true, attributeFilter: ["aria-expanded"] });
  popups.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-open"] });
  const dump = () => {
    const trigger = opener.trigger ?? opener.element;
    const box = trigger?.getBoundingClientRect();
    const popups = [...document.querySelectorAll('[data-ouro="menu"], [role="menu"], [role="dialog"], [data-open], [data-popup-open]')].map((node) => node.outerHTML.slice(0, 160));
    return [
      `opener: ${trigger ? `connected=${trigger.isConnected} expanded=${trigger.getAttribute("aria-expanded")} disabled=${(trigger as HTMLButtonElement).disabled} box=${box ? [box.left, box.top, box.width, box.height].map(Math.round).join(",") : "?"}` : "none"}`,
      `focus: ${document.activeElement?.tagName}${document.activeElement?.getAttribute("aria-label") ? `[${document.activeElement.getAttribute("aria-label")}]` : ""}`,
      `popups: ${popups.length === 0 ? "none" : popups.join(" || ")}`,
      `events: ${log.join(" | ")}`,
    ].join("\n");
  };
  try {
    await opener.open();
    await vi.waitFor(() => {
      if (current() && !openPopup()) throw new Error(`opening "${opener.name}" opened no overlay`);
    }, waitOptions);
    if (!current()) throw new Error(`the story was cleaned up while "${opener.name}" was opening`);
  } catch (error) {
    // Any failure of the press carries what it did: Playwright's own timeout too, which its call log alone does not explain.
    if (error instanceof Error) error.message += `\n${dump()}`;
    throw error;
  } finally {
    pressNote = undefined;
    for (const kind of kinds) document.removeEventListener(kind, note, true);
    expanded.disconnect();
    popups.disconnect();
    railChanges.disconnect();
  }
  return openPopup()!;
}

/** Closes the open overlay with Escape and waits for it to unmount. */
export async function closeOverlay(): Promise<void> {
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => {
    if (openPopup()) throw new Error("Escape did not close the overlay");
    // A popup can close before it, its backdrop and its portal unmount. A dialog or sheet still on the page takes the next opener's press
    // (#5738, #5888): its closing title and close icon cover the opener. A multiple Combobox empties its text, and drops its clear button,
    // only once its list has gone (#7016).
    if (document.querySelector('[data-ending-style], [data-slot="dialog-portal"] [data-open], [data-slot="sheet-portal"] [data-open]')) throw new Error("the page still held an open or closing part after Escape");
  }, waitOptions);
  await settle();
}
