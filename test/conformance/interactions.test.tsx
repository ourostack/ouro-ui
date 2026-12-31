import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { ReactionBar } from "@/registry/ouro/components/ouro/reaction-bar/reaction-bar";
import { AFTER_ACTION_MS, announce, announceIndependent } from "@/registry/ouro/lib/ouro/announce";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";
import { openPopupSelector, popupTriggerSelector } from "@/registry/ouro/lib/ouro/testing/popups";
import { collectControls, controlRole } from "../controls.ts";
import { accessibleName, endStories, isVisible, renderStory, settle, storyRun, storyTurn, type ConformanceParameters, type StoryEntry } from "../stories.tsx";
import { handedOverOnPress } from "../next-story.tsx";
import { brokenFor, conformanceStories, describeElement, layOut } from "./harness.ts";

// Focus and announcements after every action. Each story's controls are used one after another
// as a person would: a press on each button, link, checkbox, tab or option (Enter for one shown
// only to screen readers), a character typed into each field, an arrow key on each slider and
// scrollable region, and Escape for each popup the actions open, once its own controls are used.
// A choice that closes its popup leaves the rest of it unused, so once there is nothing new to use,
// what opened that popup is pressed again, and so is whatever leads to it when that has closed too
// (#7691). When a popup opens another (a list in a dialog, a submenu), the last one opened is used
// first, and each Escape goes back to the one under it. The run goes on after an Escape that closes
// none but changes what the page offers, as one that clears a search box or asks first does. What a
// choice left has to be offered again, unless the story says why it is not
// (`parameters.conformance.notOfferedAgain`). What the run did not use, as when its actions run out
// or a popup never closes, is listed at the end of the log (scripts/unused-controls-reporter.mts).
// After every action, focus must be on an element still in the page and shown: landing on
// <body> or on something hidden fails, unless the story declares that control's exit
// (`parameters.conformance.focusExit`). Every action runs inside `watchAnnouncements`: a live
// region announcing the same text twice in one action fails, and so does an announcement the
// story declares (`parameters.conformance.announces`) that is not heard exactly once. Links and
// form submissions navigate a hidden frame, not the test page.

/** How many controls of one part (item, part and role) a story's run uses: enough for each part's behaviour, not every day of a calendar. */
const perPart = 3;
/** The most actions one story's run takes. */
const maxActions = 60;

/**
 * How `focusExit` names one control: its component and part markers and its accessible name
 * (`"link/root Docs"`, `"unmarked/? Sign out"` for a story's own control), so a declaration
 * covers that control alone, not every control with the same name.
 */
const exitKey = (control: Element, name: string) => `${control.getAttribute("data-ouro-control") ?? "unmarked"}/${control.getAttribute("data-ouro-part") ?? "?"} ${name}`;

const identity = (control: Element) => `${control.getAttribute("data-ouro-control") ?? "unmarked"}/${control.getAttribute("data-ouro-part") ?? "?"}/${controlRole(control)}`;

/** Whether a control is drawn, if only behind an open dialog. */
function drawn(control: Element): boolean {
  const box = control.getBoundingClientRect();
  return isVisible(control) && box.width > 0 && box.height > 0;
}

/** Whether a control is shown: not inert and not hidden from assistive tech. */
const shown = (control: Element) => drawn(control) && !control.closest('[inert], [aria-hidden="true"]');

const turnedOff = (control: Element) => control.matches(':disabled, [aria-disabled="true"], [data-disabled]');

/** Whether a control can be used now: shown and enabled. */
const usable = (control: Element) => shown(control) && !turnedOff(control);

/** Whether a control is shown to screen readers only: clipped to a pixel, so no pointer can reach it. */
function clipped(control: Element): boolean {
  const box = control.getBoundingClientRect();
  return box.width <= 1 || box.height <= 1;
}

const typed = new Set(["textbox", "searchbox", "combobox", "spinbutton"]);
const arrowed = new Set(["slider", "generic"]);

const editableSelector = 'input:not([type="checkbox"], [type="radio"], [type="range"], [type="file"], [type="button"], [type="submit"], [type="reset"]), textarea, [contenteditable]';

/** What a field holds. */
const textOf = (control: HTMLElement) => (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement ? control.value : (control.textContent ?? ""));

/** Whether a control is a field that lists choices for its text, and holds some: added to, that text would match none of them. */
const prefilled = (control: HTMLElement) => controlRole(control) === "combobox" && control.matches(editableSelector) && textOf(control) !== "";

/** Selects what a field holds, so the next character typed replaces it. */
function selectText(control: HTMLElement): void {
  if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) control.select();
  else getSelection()?.selectAllChildren(control);
}

/**
 * Uses a control once, as a person would. Resolves false when the browser could not reach it for `patience` ms
 * (covered by something else). With `over`, a field's text is typed over, not added to: the same text opens the
 * same list again.
 */
async function operate(control: HTMLElement, over: boolean, patience: number): Promise<boolean> {
  const current = storyTurn();
  const role = controlRole(control);
  const editable = control.matches(editableSelector);
  if (clipped(control)) {
    control.focus();
    if (over && editable) selectText(control);
    await userEvent.keyboard(arrowed.has(role) ? "{ArrowRight}" : editable ? "a" : "{Enter}");
    return true;
  }
  try {
    await userEvent.click(control, { timeout: patience });
  } catch {
    return false;
  }
  // The keys would go to whatever the next story has focused.
  if (!current()) return true;
  if (typed.has(role) && editable) {
    // After the click, which puts the caret in the text and so ends any selection.
    if (over) selectText(control);
    await userEvent.keyboard("a");
  }
  else if (arrowed.has(role)) await userEvent.keyboard("{ArrowRight}");
  return true;
}

/** Where focus is, when it is lost: on <body>, or on an element that is gone or hidden. */
function lostFocus(): string | null {
  const active = document.activeElement;
  if (!active || active === document.body || active === document.documentElement) return "focus fell to <body>";
  if (!active.isConnected) return "focus is on an element no longer in the page";
  if (!active.checkVisibility({ visibilityProperty: true })) return `focus is on a hidden element: ${describeElement(active)}`;
  return null;
}

/**
 * Where links and form submissions go instead of the test page: a hidden frame every navigation
 * without a target of its own is sent to (`<base target>`), so a story's link or a form with no
 * submit handler runs as it would in an app, its handlers and default action included, and the
 * test page stays.
 */
const sink = "ouro-conformance-navigation";

/** The page's own timers of AFTER_ACTION_MS that have still to run: messages a component holds back until the person pauses. */
const late = new Set<number>();
/** The page's own shorter timers that have still to run and may be an announcer's: `announce` writes after 100 ms, or after the longer `delayMs` a caller asks for. */
const soon = new Set<number>();
const leastAnnouncerDelayMs = 100;
const { setTimeout: startTimer, clearTimeout: stopTimer } = window;
beforeAll(() => {
  window.setTimeout = ((run: TimerHandler, delay?: number, ...rest: unknown[]) => {
    const waiting = delay === AFTER_ACTION_MS ? late : delay !== undefined && delay >= leastAnnouncerDelayMs && delay < AFTER_ACTION_MS ? soon : undefined;
    if (!waiting || typeof run !== "function") return startTimer(run, delay, ...rest);
    const id = startTimer(() => {
      waiting.delete(id);
      run(...rest);
    }, delay);
    waiting.add(id);
    return id;
  }) as typeof window.setTimeout;
  window.clearTimeout = (id) => {
    late.delete(Number(id));
    soon.delete(Number(id));
    stopTimer(id);
  };
});
afterAll(() => Object.assign(window, { setTimeout: startTimer, clearTimeout: stopTimer }));

beforeAll(() => {
  const frame = Object.assign(document.createElement("iframe"), { name: sink, hidden: true });
  // Sandboxed, so a page loaded into it (the test page itself, for a form with no action) runs no script.
  frame.setAttribute("sandbox", "");
  const base = Object.assign(document.createElement("base"), { target: sink });
  frame.dataset["testHarness"] = "";
  document.documentElement.append(frame);
  document.head.prepend(base);
});
afterAll(() => {
  document.querySelector(`iframe[name="${sink}"]`)?.remove();
  document.querySelector(`base[target="${sink}"]`)?.remove();
});
beforeEach(async () => {
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});
/**
 * Ends a story's turn. The announcer goes with it, even when a check never stops, and so does a message still to be
 * written, in a region of its own or not: no later story waits for it or hears it (#7805). The next message makes a new
 * announcer.
 */
async function endTurn(limit?: number): Promise<void> {
  vi.restoreAllMocks();
  late.clear();
  soon.clear();
  try {
    await endStories(limit);
  } finally {
    late.clear();
    soon.clear();
    for (const region of document.querySelectorAll("[data-ouro-announcer]")) region.remove();
  }
}
afterEach(() => endTurn());

/**
 * Waits for each message an action asked for once the person pauses (`AFTER_ACTION_MS`), in the shared announcer or a
 * region of its own, so one said twice is heard under that action's watch (#7834). An action that asks for none, or
 * takes it back, waits for nothing.
 */
async function lateMessagesWritten(): Promise<void> {
  if (late.size === 0) return;
  const end = performance.now() + AFTER_ACTION_MS + 1000;
  while (late.size > 0 && performance.now() < end) await new Promise((resolve) => requestAnimationFrame(resolve));
  // The message a component keeps in its state is on the page once React has drawn it.
  await settle();
}

/**
 * Waits, up to a second, for the shared announcer, and any announcer a message has to itself, to write what an action
 * asked of it. Each is empty until its timer writes, so an announcer that is empty with no timer left had its
 * message taken back, or never had one, and is not waited for. A write that came late, after the next action's watch
 * began, was heard in both (#1431: "Loading" twice).
 */
async function announcerWritten(): Promise<void> {
  await lateMessagesWritten();
  const end = performance.now() + 1000;
  while (soon.size > 0 && performance.now() < end) {
    if ([...document.querySelectorAll("[data-ouro-announcer]")].every((region) => region.textContent !== "")) return;
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
}

const busy = (control: HTMLElement | undefined) => control?.isConnected === true && control.getAttribute("aria-busy") === "true";

/**
 * Waits, up to three seconds, for the answer to a press that made its own button busy (a confirmation that is
 * deleting something). An answer left behind arrives in a later action, or in the next story (#7691).
 */
async function answered(control: HTMLElement | undefined): Promise<void> {
  const end = performance.now() + 3000;
  while (busy(control) && performance.now() < end) await new Promise((resolve) => requestAnimationFrame(resolve));
}

/** The components a control is in, innermost first: read before a press, as the press may take the control away. */
function componentsOf(control: HTMLElement | undefined): Element[] {
  const found: Element[] = [];
  for (let at = control?.closest("[data-ouro]"); at; at = at.parentElement?.closest("[data-ouro]")) found.push(at);
  return found;
}

async function actionSettled(control: HTMLElement | undefined, components: Element[], wasBusy = false): Promise<void> {
  // An optimistic press stays usable while its answer is pending. Keep that answer
  // under this watch, not the next press's (whose click clears the previous refusal).
  // The pending marker distinguishes an action from a story's static loading state.
  const pending = components.find((component) => component.isConnected && component.matches('[data-ouro-pending][aria-busy="true"]'));
  if (pending) await expect.poll(() => pending.isConnected && pending.getAttribute("aria-busy") === "true").toBe(false);
  if (!wasBusy) await answered(control);
  await settle();
  await announcerWritten();
}

/**
 * What came of pressing an opener again for what a choice left, in its own popup or past it: something covered it, what
 * the press was for (or the next button towards it) was missing or turned off, or it was offered.
 */
type Outcome = "covered" | "missing" | "off" | "offered";

/** A control that opened a popup, and what the run has used in that popup so far. */
interface PopupOpener {
  control: HTMLElement;
  /** The button it had before the page put one with another name in its place, until what that opens shows whether it is the same. */
  before: HTMLElement | undefined;
  /** How to find it again when the page has built another in its place, as an item of a reopened menu is. */
  key: string;
  /** Every control on the page when it was last there: none of them was built in its place. */
  page: ReadonlySet<Element>;
  /** How many controls beside it, itself included, had its key then, and which of them it was. */
  peers: number;
  position: number;
  /** What it was in, innermost first: a button can show only while the pointer is over its row. */
  around: Element[];
  /** The `closedAt` the run last pointed at its row for. */
  pointedFor: number;
  /** Whether the page took it away for good, and built none in its place. */
  gone: boolean;
  /** What it was called when first pressed, and how a declaration names it. */
  name: string;
  exit: string;
  /** The opener of the popup it is in itself. */
  parent: PopupOpener | undefined;
  /** How many controls of each key were used in its popup, however often that opened. */
  done: Map<string, number>;
  /** What a choice left unused in its popup, by key and identity, until it is offered again or something new there is used. */
  left: Map<string, string>;
  /** Whether a choice closed its popup and nothing has looked at what it offers since: the choice can have brought another. */
  closed: boolean;
  /** The step a choice last closed its popup in. */
  closedAt: number;
  /** Whether its popup, once a choice had closed it, was not offered again in full: a press opened nothing, or something left was missing. */
  withheld: boolean;
  /** Whether a press since the last such choice brought its popup back with everything that was left. */
  offered: boolean;
  /** Whether a press after any such choice did. */
  everOffered: boolean;
  /** What pressing it again came to, by the opener (itself, or one past its popup) it was pressed for, until a choice closes that one's popup again. */
  outcomes: Map<PopupOpener, Outcome>;
}

const controlKey = (control: HTMLElement) => `${identity(control)} ${accessibleName(control)}`;

/** What holds a control, innermost first, short of the page itself. */
function ancestorsOf(control: Element): Element[] {
  const around: Element[] = [];
  for (let at = control.parentElement; at && at !== document.body; at = at.parentElement) around.push(at);
  return around;
}

const controlsIn = (scope: ParentNode) => collectControls(scope).filter((control): control is HTMLElement => control instanceof HTMLElement);

/** One popup, from when it opens until it closes, whichever of its elements matches the selector meanwhile. */
class Popup {
  /** The elements it opened with: one popup can match at two (a positioner and the list in it), the outer one first. */
  readonly #elements: Element[];

  constructor(elements: Element[]) {
    this.#elements = elements;
  }

  /** Its outermost element that is open now. A wrapper that matches only while it holds a list gives way to the dialog in it. */
  root(open: ReadonlySet<Element>): Element | undefined {
    return this.#elements.find((element) => open.has(element));
  }
}

/** The popups open on the page, in the order they opened. */
class PopupLevels {
  #seen = new Set<Element>();
  #levels: Popup[] = [];

  /** Reads the page again, and returns the popups that opened since it was last read. */
  update(): Popup[] {
    const open = new Set(document.querySelectorAll(openPopupSelector));
    this.#levels = this.#levels.filter((popup) => popup.root(open));
    // A wrapper that matches once a list appears inside an open popup is that popup, not another.
    const joined = [...open].filter((element) => !this.#seen.has(element) && !this.#levels.some((popup) => element.contains(popup.root(open)!)));
    const outer = joined.filter((element) => !joined.some((other) => other !== element && other.contains(element)));
    const fresh = outer.map((element) => new Popup(joined.filter((other) => element.contains(other))));
    this.#seen = open;
    this.#levels.push(...fresh);
    return fresh;
  }

  /** What to look for controls in. */
  rootOf(popup: Popup): Element {
    return popup.root(this.#seen) ?? document.body;
  }

  /** The popup a control is in, if any: the last opened, when one is inside another. */
  holding(control: Element): Popup | undefined {
    return this.#levels.findLast((popup) => popup.root(this.#seen)?.contains(control));
  }

  get open(): readonly Popup[] {
    return this.#levels;
  }
}

/** The openers whose popup a choice closed, `opener` itself and each one in or past its popup, that a press of it has not looked for yet. */
function wantedPast(opener: PopupOpener, openers: PopupOpener[]): PopupOpener[] {
  const past = new Set([opener]);
  // A set visits what is added to it on the way, and an opener that leads back to itself once.
  for (const at of past) for (const other of openers) if (other.parent === at) past.add(other);
  return [...past].filter((other) => other.closed && !other.outcomes.has(other) && !opener.outcomes.has(other));
}

/** The next opener to press, in the popup `opener` opens, on the way to `wanted`. */
function nextTowards(opener: PopupOpener, wanted: PopupOpener): PopupOpener {
  let at = wanted;
  while (at.parent && at.parent !== opener) at = at.parent;
  return at;
}

/** The opener in `scope` to press again for what a choice left in its popup or past it. */
function openerToPressAgain(openers: PopupOpener[], scope: ParentNode): PopupOpener | undefined {
  const controls = controlsIn(scope).filter(usable);
  return openers.find((opener) => wantedPast(opener, openers).length > 0 && controls.includes(opener.control));
}

/** Notes what is on the page with each opener, to tell later whether another control was built in its place. */
function noteBeside(openers: PopupOpener[], levels: PopupLevels): void {
  const present = openers.filter(({ control }) => control.isConnected);
  if (present.length === 0) return;
  const controls = controlsIn(document.body);
  const page = new Set<Element>(controls);
  for (const opener of present) {
    const { control } = opener;
    const key = controlKey(control);
    const peers = controls.filter((part) => identity(part) === identity(control) && levels.holding(part) === levels.holding(control) && controlKey(part) === key);
    Object.assign(opener, { key, page, peers: peers.length, position: peers.indexOf(control), around: ancestorsOf(control) });
  }
}

/**
 * Finds the control the page built in the place of each opener that is gone. One that was on the page beside it is
 * not that, whatever its name. Where fewer have its name than before, the one whose popup a choice closed last is the one that left.
 */
function rebind(openers: PopupOpener[], levels: PopupLevels, openedBy: WeakMap<Popup, PopupOpener>): void {
  const lost = openers.filter(({ control, gone }) => !gone && !control.isConnected);
  if (lost.length === 0) return;
  const controls = controlsIn(document.body);
  // A button can give way to its own popup and come back when that closes.
  const away = lost.filter((opener) => levels.open.some((level) => openedBy.get(level) === opener));
  const back = lost.filter((opener) => !away.includes(opener));
  const alike = (opener: PopupOpener, others: PopupOpener[]) => others.filter(({ key, parent }) => key === opener.key && parent === opener.parent);
  const latest = back.filter((opener) => alike(opener, back).every(({ closedAt }) => closedAt <= opener.closedAt));
  for (const opener of back) {
    const popup = opener.parent && levels.open.find((level) => openedBy.get(level) === opener.parent);
    // What is in a closed popup can't be told yet.
    if (opener.parent && !popup) continue;
    const here = controls.filter((part) => identity(part) === identity(opener.control) && levels.holding(part) === popup);
    const free = here.filter((part) => !opener.page.has(part) && !openers.some(({ control }) => control === part));
    const same = here.filter((part) => controlKey(part) === opener.key);
    if (same.length === 0) {
      const opens = opener.control.getAttribute("aria-haspopup");
      const others = new Set(lost.map(({ key }) => key));
      const renamed = opens === null ? [] : free.filter((part) => part.getAttribute("aria-haspopup") === opens && !others.has(controlKey(part)));
      if (renamed.length === 1) Object.assign(opener, { before: opener.before ?? opener.control, control: renamed[0]! });
      continue;
    }
    const waiting = alike(opener, away);
    const fewer = same.length + waiting.length < opener.peers;
    if (fewer && latest.includes(opener)) {
      opener.gone = true;
      continue;
    }
    const missing = fewer ? [...waiting, ...alike(opener, latest)] : waiting;
    const there = same[opener.position - missing.filter(({ position }) => position < opener.position).length];
    const found = there && free.includes(there) ? there : same.find((part) => free.includes(part));
    if (found) opener.control = found;
  }
}

/**
 * Points at what an opener was in, for one that shows only while the pointer is over its row, and waits up to a second
 * for it. Returns whether there was one still to look for this way.
 */
async function pointAtRow(openers: PopupOpener[], levels: PopupLevels, openedBy: WeakMap<Popup, PopupOpener>): Promise<boolean> {
  const hidden = (opener: PopupOpener) => !(opener.control.isConnected && shown(opener.control));
  const opener = openers.find((each) => !each.gone && !each.parent && hidden(each) && each.pointedFor !== each.closedAt && wantedPast(each, openers).length > 0);
  if (!opener) return false;
  opener.pointedFor = opener.closedAt;
  const at = opener.around.findIndex((element) => element.isConnected && drawn(element));
  const row = opener.around[at];
  if (!row) return true;
  // With its row gone, what is left to point at is the list, where another row's button would show.
  const left = opener.around[at - 1];
  if (left && !left.isConnected && (left.matches('li, tr, [role="listitem"], [role="row"], [role="option"]') || [...row.children].some((other) => other.tagName === left.tagName && other.className === left.className))) return true;
  try {
    // Two moves: one that ends where the pointer already is would be no move at all.
    await userEvent.hover(row, { position: { x: 1, y: 1 }, timeout: 2000 });
    await userEvent.hover(row, { timeout: 2000 });
  } catch {
    // Something covers the row, so the button stays hidden, and the run says so.
    return true;
  }
  const end = performance.now() + 1000;
  while (hidden(opener) && performance.now() < end) {
    await frame();
    rebind(openers, levels, openedBy);
  }
  await settle();
  return true;
}

/** What the page offers, to tell whether an Escape that closed no popup changed it. */
const offering = (levels: PopupLevels) =>
  [levels.open.length, ...controlsIn(document.body).filter(shown).map((control) => [controlKey(control), turnedOff(control), textOf(control), (control as HTMLInputElement).checked, ...["aria-expanded", "aria-checked", "aria-selected", "aria-pressed"].map((name) => control.getAttribute(name))].join(" "))].join("\n");

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** What one run of a story found. */
interface StoryRun {
  /** Each action after which focus was lost or a message was heard twice, and what else is wrong. */
  problems: string[];
  /** Each declaration for a control the page never showed. It may show at another width. */
  unshown: string[];
  /** The controls the run did not use, other than those of a part it used enough of. */
  unused: string[];
}

/** Uses a story's controls one after another, and says what is wrong with it. */
function useStory(entry: StoryEntry): Promise<StoryRun> {
  return storyRun(`the actions check of ${entry.id}`, (current) => useStoryInTurn(entry, current));
}

async function useStoryInTurn({ Story, parameters }: StoryEntry, current: () => boolean): Promise<StoryRun> {
  const declared: ConformanceParameters = parameters.conformance ?? {};
  const host = await renderStory(Story);
  layOut(host, parameters);
  await settle();
  const used = new Set<Element>();
  const counts = new Map<string, number>();
  const problems: string[] = [];
  const unshown: string[] = [];
  const unreached: string[] = [];
  const exited = new Set<string>();
  const pressed = new Set<string>();
  // What the browser could not press, as when something covers it.
  const blocked = new Set<string>();
  // Whether a cover outlasted the wait for it, so that a later press does not wait as long again.
  let coverStays = false;
  const logs = declared.logs ?? {};
  const logged = new Set<string>();
  // Mocked only for a story that declares a message: any other story's fails its test by itself.
  const warn = declared.logs ? vi.spyOn(console, "warn").mockImplementation(() => {}) : undefined;
  const openers: PopupOpener[] = [];
  const openedBy = new WeakMap<Popup, PopupOpener>();
  const levels = new PopupLevels();
  // A story that says a popup is not offered again is used in full, so that every choice in it can show whether that is so.
  const enough = (part: string) => !declared.notOfferedAgain && (counts.get(part) ?? 0) >= perPart;
  const untouched = (scope: ParentNode) => controlsIn(scope).filter((control) => !used.has(control) && usable(control));
  const unused = (scope: ParentNode) => untouched(scope).filter((control) => !enough(identity(control)));
  // Every control shown so far, by the names declarations use.
  const seen = new Set<string>();
  const declares = Boolean(declared.notOfferedAgain ?? declared.focusExit ?? declared.logs);
  const look = () => {
    if (!declares) return;
    for (const control of controlsIn(document.body).filter(shown)) {
      const name = accessibleName(control);
      seen.add(exitKey(control, name)).add(name);
    }
  };
  const newOpener = (control: HTMLElement, key: string, name: string, parent: PopupOpener | undefined, page: ReadonlySet<Element>, peers: HTMLElement[], around: Element[]): PopupOpener => ({ control, before: undefined, key, page, peers: peers.length, position: peers.indexOf(control), around, pointedFor: -1, gone: false, name, exit: exitKey(control, name), parent, done: new Map(), left: new Map(), closed: false, closedAt: -1, withheld: false, offered: false, everOffered: false, outcomes: new Map() });
  const openerOf = (...[control, ...rest]: Parameters<typeof newOpener>): PopupOpener => {
    const known = openers.find((opener) => opener.control === control);
    if (known) return known;
    const opener = newOpener(control, ...rest);
    openers.push(opener);
    return opener;
  };
  // What Escape opens, as a question before a dialog closes. Nothing presses it again but another Escape.
  const escaped = newOpener(document.body, "Escape", "Escape", undefined, new Set(), [], []);
  // A popup is often built again each time it opens: what was used in it before counts as used in this one.
  // Returns what opened it: not `opener`, when the button found in its place opens something else.
  const recognise = (popup: Popup, opener: PopupOpener): PopupOpener => {
    const { control, before: was } = opener;
    const parts = controlsIn(levels.rootOf(popup)).map(controlKey);
    if (was && parts.length > 0) {
      opener.before = undefined;
      if (!parts.some((part) => opener.left.has(part) || opener.done.has(part))) {
        opener.control = was;
        return recognise(popup, openerOf(control, controlKey(control), accessibleName(control), opener.parent, new Set(controlsIn(document.body)), [control], ancestorsOf(control)));
      }
    }
    openedBy.set(popup, opener);
    const times = new Map(opener.done);
    for (const part of controlsIn(levels.rootOf(popup))) {
      const key = controlKey(part);
      // Offered again, if only to say it cannot be used now.
      opener.left.delete(key);
      const before = times.get(key) ?? 0;
      if (before === 0) continue;
      times.set(key, before - 1);
      used.add(part);
    }
    return opener;
  };
  // The last control pressed, for a popup that opens only after its action has settled.
  let last: (() => PopupOpener) | undefined;
  // When the last button that doesn't say it opens anything was pressed. It can open a popup all the same.
  let unsaid = -Infinity;
  const opensLate = async () => {
    const open = () => document.querySelector(openPopupSelector) !== null;
    while (!open() && performance.now() < unsaid + 500) await frame();
    unsaid = -Infinity;
    return open();
  };
  // What the page offered around each Escape since then, so that one that only goes back and forth ends the run.
  const offers = new Set<string>();
  let step = 0;
  for (; step < maxActions; step++) {
    // Its test has ended, by running out of time: what is on the page now is the next test's to use.
    if (!current()) return { problems, unshown: [], unused: [] };
    for (const late of levels.update()) if (last) recognise(late, last());
    rebind(openers, levels, openedBy);
    noteBeside(openers, levels);
    look();
    const popup = levels.open.at(-1);
    const scope = popup ? levels.rootOf(popup) : document.body;
    const inside = popup ? openedBy.get(popup) : undefined;
    const pool = unused(scope);
    // What is new comes first, so opening a popup again never takes an action from a control no action has used.
    const again = pool.length === 0 ? openerToPressAgain(openers, scope) : undefined;
    const wanted = again && wantedPast(again, openers)[0];
    // One the story declares goes first, so that no other control takes it away before the run can judge it.
    const first = pool.find((part) => declared.notOfferedAgain?.[exitKey(part, accessibleName(part))]) ?? pool[0];
    const control = first ?? again?.control;
    const name = control ? accessibleName(control) : "Escape";
    const action = control ? `using "${name}" (${identity(control)})${again ? " again" : ""}` : "pressing Escape";
    if (!control && !popup) {
      if (await opensLate()) continue;
      if (await pointAtRow(openers, levels, openedBy)) continue;
      break;
    }
    const key = control ? controlKey(control) : "";
    const before = [...levels.open];
    const offeredBefore = control ? "" : offering(levels);
    const announcements = watchAnnouncements();
    const wasBusy = busy(control);
    const components = componentsOf(control);
    try {
      if (control) {
        used.add(control);
        offers.clear();
        if (!again) {
          counts.set(identity(control), (counts.get(identity(control)) ?? 0) + 1);
          inside?.done.set(key, (inside.done.get(key) ?? 0) + 1);
          if (inside) Object.assign(inside, { left: new Map<string, string>(), closed: false });
        }
        // Read before the press, which may take the popup, or the control itself, away. A part the run has used enough of counts: it can still be offered again or not.
        const leaves = new Map(before.map((level) => [level, new Map(untouched(levels.rootOf(level)).map((part) => [controlKey(part), identity(part)]))]));
        const page = controlsIn(document.body);
        const peers = page.filter((part) => identity(part) === identity(control) && levels.holding(part) === popup && controlKey(part) === key);
        const around = ancestorsOf(control);
        const opener = () => again ?? openerOf(control, key, name, inside, new Set(page), peers, around);
        const opens = again !== undefined || control.matches(popupTriggerSelector);
        // A toast can lie over a button for a few seconds. Only a cover that stays is a fault.
        const reached = await operate(control, again !== undefined || prefilled(control), again && !coverStays ? 12_000 : 2000);
        if (!reached) {
          if (again) {
            again.outcomes.set(wanted!, "covered");
            coverStays = true;
          } else {
            unreached.push(key);
            blocked.add(exitKey(control, name)).add(name);
          }
          continue;
        }
        pressed.add(exitKey(control, name)).add(name);
        last = opener;
        const known = again !== undefined || openers.some((each) => each.control === control);
        unsaid = opens || controlRole(control) !== "button" ? -Infinity : performance.now();
        await actionSettled(control, components, wasBusy);
        const fresh = levels.update();
        const listed = () => fresh.some((next) => levels.open.includes(next) && controlsIn(levels.rootOf(next)).some(usable));
        if (current() && control.isConnected && prefilled(control) && !listed() && !before.some((level) => !levels.open.includes(level))) {
          // No choice matches what was typed. A field with nothing in it lists them all.
          selectText(control);
          await userEvent.keyboard("{Backspace}");
          await actionSettled(control, components, wasBusy);
          fresh.push(...levels.update());
        }
        // A popup, and what is in it, can load each time it opens.
        // The first press of a button that says it opens one is given longer, as one that opens nothing leaves what is in it unused.
        const promises = opens && !known && !control.matches(editableSelector) && before.every((level) => levels.open.includes(level));
        let end = performance.now() + (promises ? 3000 : 1000);
        while (opens && fresh.length === 0 && performance.now() < end) {
          await frame();
          fresh.push(...levels.update());
        }
        if (promises && fresh.length === 0) problems.push(`after ${action}: nothing opened within 3 seconds, though its aria-haspopup says something does, so what it opens was never used`);
        for (const level of before) {
          const closed = openedBy.get(level);
          const left = leaves.get(level)!;
          // A press that only led somewhere brings nothing new, so with nothing left its popup is not opened once more.
          if (!closed || levels.open.includes(level) || (again && [...left.values()].every(enough))) continue;
          Object.assign(closed, { left, closed: true, closedAt: step, offered: false });
          for (const other of openers) other.outcomes.delete(closed);
          // Something new used on the way to another popup closed this one before the run got there.
          if (!again) for (const [towards, outcome] of closed.outcomes) if (outcome === "offered") closed.outcomes.delete(towards);
        }
        const towards = again && wanted && wanted !== again ? nextTowards(again, wanted) : undefined;
        const awaited = !again ? [] : towards ? [towards.key] : [...again.left].filter(([, part]) => !enough(part)).map(([part]) => part);
        if (!again) end = performance.now() + 1000;
        for (const next of fresh) {
          // On its way to another popup, and in one that opens for the first time, the run waits only for something to use.
          const waits = () => {
            const parts = controlsIn(levels.rootOf(next));
            const keys = new Set(parts.map(controlKey));
            if (awaited.some((part) => !keys.has(part))) return true;
            // The choice that closed it can have added another, which may be the last to load.
            return again && !towards ? parts.every((part) => again.done.has(controlKey(part))) : parts.length === 0;
          };
          while (levels.open.includes(next) && performance.now() < end && waits()) {
            await frame();
            levels.update();
          }
          const by = recognise(next, opener());
          last = () => by;
        }
        // The button found in its place opened something else, so this says nothing of what it left.
        const same = again?.control === control;
        if (again && same && towards) {
          const found = fresh.filter((next) => levels.open.includes(next)).flatMap((next) => controlsIn(levels.rootOf(next))).filter((part) => controlKey(part) === towards.key);
          again.outcomes.set(wanted!, found.length === 0 ? "missing" : found.every(turnedOff) ? "off" : "offered");
        } else if (again && same) {
          const all = fresh.length > 0 && again.left.size === 0;
          again.outcomes.set(again, all ? "offered" : "missing");
          if (all) again.offered = again.everOffered = true;
          else again.withheld = true;
        }
      } else {
        last = undefined;
        await userEvent.keyboard("{Escape}");
        await actionSettled(undefined, []);
        for (const next of levels.update()) recognise(next, escaped);
      }
      for (const [message] of warn?.mock.calls.splice(0) ?? []) {
        const words = logs[name];
        if (control && words !== undefined && String(message).includes(words)) logged.add(name);
        else problems.push(`after ${action}: printed "${String(message)}"`);
      }
      const lost = lostFocus();
      const exit = control ? exitKey(control, name) : "";
      if (lost && control && declared.focusExit?.[exit]) exited.add(exit);
      else if (lost) problems.push(`after ${action}: ${lost}`);
      // By text, across every live region: the same message from two regions (a toast and a
      // status line both saying "Saved") is heard twice, as surely as from one region twice.
      const heard = new Map<string, number>();
      for (const { text } of announcements.changes) heard.set(text, (heard.get(text) ?? 0) + 1);
      for (const [text, times] of heard) if (times > 1) problems.push(`after ${action}: "${text}" was announced ${times} times`);
      const expected = control && !again ? declared.announces?.[name] : undefined;
      if (expected !== undefined && announcements.count(expected) !== 1) problems.push(`after ${action}: "${expected}" was announced ${announcements.count(expected)} times, not once`);
    } finally {
      announcements.stop();
    }
    // Escape goes back one popup at a time; one that neither closes any nor changes what is offered leaves nothing more to reach.
    if (!control && before.every((level) => levels.open.includes(level))) {
      const offeredNow = offering(levels);
      offers.add(offeredBefore);
      if (offers.has(offeredNow)) break;
      offers.add(offeredNow);
    }
  }
  levels.update();
  rebind(openers, levels, openedBy);
  look();
  const cutShort = step === maxActions || levels.open.length > 0;
  for (const opener of openers) {
    const { exit, left, outcomes } = opener;
    // One of a part the run has used enough of was not looked for.
    const missing = [...left].filter(([, part]) => !enough(part)).map(([key]) => key);
    if (missing.length === 0) continue;
    const unmet = `what a choice left unused there was never used: ${missing.join(", ")}`;
    const reason = `(if it should not, say why in parameters.conformance.notOfferedAgain["${exit}"])`;
    // The openers that lead to it, itself first.
    const way = [opener];
    for (const at of way) if (at.parent && !way.includes(at.parent)) way.push(at.parent);
    const covered = way.find((at) => at.outcomes.get(opener) === "covered");
    const led = way.find((at) => at !== opener && ["missing", "off"].includes(at.outcomes.get(opener) ?? ""));
    // The outermost that can't be pressed. One that is only not shown may be behind an open popup, or in one the run had still to open again.
    const stopped = outcomes.has(opener) ? undefined : way.findLast((at) => (at.control.isConnected ? shown(at.control) && turnedOff(at.control) : !cutShort) || (!cutShort && !at.parent && !shown(at.control)));
    if (covered) problems.push(`using "${covered.name}" again was not possible: the browser could not press it, as when something covers it, so ${covered === opener ? "" : `"${opener.key}" was not reached and `}${unmet}`);
    else if (declared.notOfferedAgain?.[exit] || (stopped && declared.notOfferedAgain?.[stopped.exit])) continue;
    else if (outcomes.has(opener)) problems.push(`using "${opener.name}" again did not offer what a choice left unused there: ${missing.join(", ")} ${reason}`);
    else if (led) {
      const next = nextTowards(led, opener).key;
      problems.push(`using "${led.name}" again ${led.outcomes.get(opener) === "off" ? `offered "${next}" turned off` : `did not lead back to "${next}"`}, so ${next === opener.key ? "" : `"${opener.key}" was not reached and `}${unmet} ${reason}`);
    } else if (stopped) {
      const state = !stopped.control.isConnected ? "no longer on the page" : turnedOff(stopped.control) ? "turned off" : "hidden";
      problems.push(`using "${stopped.name}" again was not possible: it is ${state}, so ${stopped === opener ? "" : `"${opener.key}" was not reached and `}${unmet} ${reason}`);
    } else unreached.push(...missing);
  }
  // No button brings back what an Escape opened, so what a choice left there is only listed.
  unreached.push(...[...escaped.left].filter(([, part]) => !enough(part)).map(([key]) => key));
  // One that can't be pressed any more keeps its reason. One that is not shown may only be hidden by an open popup or, at the limit, be in a popup the run had still to open again.
  const outOfReach = ({ control, parent, outcomes }: PopupOpener) => {
    if ([...outcomes.values()].includes("covered") || (control.isConnected && shown(control) && turnedOff(control))) return true;
    return levels.open.length === 0 && !(control.isConnected && usable(control)) && (step < maxActions || !parent);
  };
  const uncovered = "the browser could not press it, as when something covers it";
  for (const key of Object.keys(declared.notOfferedAgain ?? {})) {
    const named = openers.filter(({ exit }) => exit === key);
    if (named.some((opener) => opener.withheld || (opener.closed && !opener.offered && outOfReach(opener)))) continue;
    const everOffered = named.some((opener) => opener.everOffered);
    const untried = named.some(({ closed, offered }) => closed && !offered);
    const staysOpen = levels.open.some((level) => named.includes(openedBy.get(level)!) && unused(levels.rootOf(level)).length === 0);
    const early = "the run ended before using it again showed whether that is so: give it a story of its own, with fewer controls";
    if (!seen.has(key)) {
      if (cutShort) problems.push(`notOfferedAgain declares "${key}", but no control the run saw has that name, and the run ended before it had used every control: check the name, or give it a story of its own, with fewer controls`);
      else unshown.push(`notOfferedAgain declares "${key}", but no control has that name: correct it or remove the declaration`);
    } else if (blocked.has(key) && !pressed.has(key)) problems.push(`notOfferedAgain declares "${key}", but ${uncovered}`);
    else if (staysOpen && !everOffered && !untried) problems.push(`notOfferedAgain declares "${key}", but no choice closes what it opens: remove the declaration`);
    else if (cutShort ? (named.length === 0 ? !pressed.has(key) : untried || !everOffered) : untried && !everOffered) problems.push(`notOfferedAgain declares "${key}", but ${early}`);
    else if (everOffered) problems.push(`notOfferedAgain declares "${key}", but using it again offered everything: remove the declaration`);
    else if (named.length > 0) problems.push(`notOfferedAgain declares "${key}", but no choice closed what it opens: remove the declaration`);
    else problems.push(`notOfferedAgain declares "${key}", but ${pressed.has(key) ? "it opened nothing" : "the run never used it"}: remove the declaration`);
  }
  // Why a declared control did not do what its story says.
  const undone = (key: string, did: string) => (pressed.has(key) ? `using it ${did}: remove the declaration` : blocked.has(key) ? uncovered : cutShort ? "the run ended before using it: give it a story of its own, with fewer controls" : `the run never used it (it is turned off, or one of a part the run uses ${perPart} of)`);
  const judge = (key: string, says: string, did: string) => {
    if (!seen.has(key) && !cutShort) unshown.push(`${says}, but no control has that name: correct it or remove the declaration`);
    else problems.push(`${says}, but ${undone(key, did)}`);
  };
  for (const key of Object.keys(declared.focusExit ?? {})) if (!exited.has(key)) judge(key, `focusExit declares "${key}"`, "kept focus in the page");
  for (const [name, message] of Object.entries(logs)) if (!logged.has(name)) judge(name, `logs declares "${message}" for "${name}"`, "printed no such message");
  const over = controlsIn(document.body).filter((control) => !used.has(control) && drawn(control) && !turnedOff(control) && !enough(identity(control)));
  return { problems, unshown, unused: [...unreached, ...over.map(controlKey)] };
}

/** The declarations each story's run at one width had no control for, and that width. */
const unshownBefore = new Map<string, { width: number; unshown: string[] }>();

/** The declarations that no control answers at this width or the one before it. A button that shows at one width alone is judged there. */
function unshownAtEveryWidth(id: string, width: number, unshown: string[]): string[] {
  const before = unshownBefore.get(id);
  if (before && before.width !== width) return unshown.filter((each) => before.unshown.includes(each));
  unshownBefore.set(id, { width, unshown });
  return [];
}

/** What a story's test hands scripts/unused-controls-reporter.mts. */
interface UnusedMeta {
  unusedControls?: string[];
}

it("keeps a pending reaction's refusal inside its own action's announcement watch", async () => {
  let refuse: (error: Error) => void = () => {};
  const reason = "The server refused that reaction";
  const host = await renderStory(() => (
    <ReactionBar
      reactions={[]}
      quick={[{ key: "wow", emoji: "😮", label: "Surprised" }]}
      optimistic
      onReact={() => new Promise<void>((_resolve, reject) => { refuse = reject; })}
    />
  ));
  const button = host.querySelector("button")!;
  for (let press = 0; press < 2; press++) {
    const heard = watchAnnouncements();
    try {
      await userEvent.click(button);
      const finished = actionSettled(button, componentsOf(button)).then(() => heard.stop());
      // Let the visual settle finish before the server answers, as an action's late
      // refusal otherwise arrives under the next action's watcher.
      await settle();
      await act(async () => refuse(new Error(reason)));
      await finished;
      expect(heard.count(reason)).toBe(1);
      expect(button.getAttribute("aria-pressed")).toBe("false");
    } finally {
      heard.stop();
    }
  }
});

it("keeps the refusal of a reaction that left as it was pressed inside its own action's watch", async () => {
  const reason = "The server refused to take that back";
  const host = await renderStory(() => (
    <ReactionBar
      reactions={[
        { key: "like", emoji: "👍", label: "Like", count: 1, mine: true },
        { key: "laugh", emoji: "😂", label: "Laugh", count: 2 },
      ]}
      optimistic
      onReact={() => new Promise<void>((_resolve, reject) => { setTimeout(() => reject(new Error(reason)), 800); })}
    />
  ));
  const button = host.querySelector("button")!;
  const heard = watchAnnouncements();
  try {
    const components = componentsOf(button);
    await userEvent.click(button);
    expect(button.isConnected).toBe(false);
    await actionSettled(button, components);
    expect(heard.count(reason)).toBe(1);
  } finally {
    heard.stop();
  }
});

it("leaves no announcer for the next story to wait on when a story closes before its message is written", async () => {
  await renderStory(() => <button type="button">Queue</button>);
  const cancelShared = announce("1 message queued", { delayMs: AFTER_ACTION_MS })!;
  const cancelOwn = announceIndependent("Queue changed")!;
  try {
    expect(document.querySelectorAll("[data-ouro-announcer]")).toHaveLength(2);
    await endTurn();
    expect(document.querySelectorAll("[data-ouro-announcer]")).toHaveLength(0);
  } finally {
    cancelShared();
    cancelOwn();
  }
});

it("leaves no announcer for the next story when a check never stops", async () => {
  void storyRun("the endless actions check", () => new Promise(() => {}));
  const cancel = announce("1 message queued")!;
  try {
    await expect(endTurn(50)).rejects.toThrow("the endless actions check");
    expect(document.querySelectorAll("[data-ouro-announcer]")).toHaveLength(0);
  } finally {
    cancel();
  }
});

it("waits for a message still to be written, and for no announcer that nothing will write to", async () => {
  const regions = () => [...document.querySelectorAll("[data-ouro-announcer]")].map((region) => region.textContent);
  const frames = vi.spyOn(window, "requestAnimationFrame");
  announce("Taken back")!();
  await announcerWritten();
  expect(regions()).toEqual([""]);
  expect(frames).not.toHaveBeenCalled();

  announceIndependent("In a region of its own");
  await announcerWritten();
  expect(regions()).toEqual(["", "In a region of its own"]);

  frames.mockClear();
  await announcerWritten();
  expect(frames).not.toHaveBeenCalled();

  announce("Shared");
  await announcerWritten();
  expect(regions()).toEqual(["Shared", "In a region of its own"]);

  announce("Later", { delayMs: 500 });
  await announcerWritten();
  expect(regions()).toEqual(["Later", "In a region of its own"]);
});

it.each([
  { part: "button", first: (end: () => void) => <button type="button" onClick={end}>First</button> },
  { part: "field", first: (end: () => void) => <input aria-label="First" onClick={end} /> },
])("stops using a story whose test ends during a press on its $part, so the next story is left alone", async ({ first }) => {
  const next = Object.assign(document.createElement("input"), { ariaLabel: "Next" });
  const pressed = vi.fn();
  next.addEventListener("click", pressed);
  let ended: Promise<void> | undefined;
  // In the press itself, so the next story is on the page and focused before the run can go on.
  const end = () => {
    ended = Promise.resolve().then(async () => {
      const closed = endTurn();
      document.body.append(next);
      next.focus();
      await closed;
    });
  };
  try {
    await actionProblems({ id: "Test/EndsDuringAPress", parameters: {}, Story: () => first(end) });
    expect(ended).toBeDefined();
    await ended;
    expect(pressed).not.toHaveBeenCalled();
    expect(next.value).toBe("");
  } finally {
    next.remove();
  }
});

describe.each([
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
])("actions at $width px", ({ width, height }) => {
  let meta: UnusedMeta = {};
  beforeEach(async ({ task }) => {
    meta = task.meta as UnusedMeta;
    await page.viewport(width, height);
  });

  it.each(conformanceStories)(
    "$id keeps focus in the page and announces each message once after every action",
    async (entry) => {
      const { problems, unshown, unused } = await useStory(entry);
      // scripts/unused-controls-reporter.mts lists them once every story has run.
      if (unused.length > 0) meta.unusedControls = unused;
      expect([...problems, ...unshownAtEveryWidth(entry.id, width, unshown)].join("\n")).toBe("");
    },
    60_000,
  );
});

/** Everything one run says against a story at the width the page has. */
async function actionProblems(entry: StoryEntry): Promise<string> {
  const { problems, unshown } = await useStory(entry);
  return [...problems, ...unshown].join("\n");
}

describe("actions prove they can fail", () => {
  beforeEach(async () => {
    await page.viewport(390, 844);
  });

  it.each(brokenFor({
    SelfRemovingButton: "focus fell to <body>",
    SecondChoiceDropsFocus: 'after using "Second" (unmarked/?/menuitem): focus fell to <body>',
    ChoiceBringsFocusDrop: 'after using "Brought" (unmarked/?/menuitem): focus fell to <body>',
    ChoiceBringsFocusDropInDialog: 'after using "Brought" (unmarked/?/menuitem): focus fell to <body>',
    LateMenuDropsFocus: 'after using "Second" (unmarked/?/menuitem): focus fell to <body>',
    FieldChoiceDropsFocus: 'after using "Sage" (unmarked/?/option): focus fell to <body>',
    DialogMenuDropsFocus: 'after using "Second" (unmarked/?/menuitem): focus fell to <body>',
    PastSubmenuDropsFocus: 'after using "Remove me" (unmarked/?/button): focus fell to <body>',
    RepeatedPressDropsFocus: 'after using "Confirm delete" (unmarked/?/button): focus fell to <body>',
    SlowWayBackDropsFocus: 'after using "Confirm delete" (unmarked/?/button): focus fell to <body>',
    WayBackCovered: 'using "Actions" again was not possible: the browser could not press it, as when something covers it, so "unmarked/?/menuitem Rename" was not reached',
    WayBackGone: 'using "Actions" again did not lead back to "unmarked/?/menuitem Delete"',
    ListLeavesDialogDropsFocus: 'after using "Remove me" (unmarked/?/button): focus fell to <body>',
    ListJoinsDialogDropsFocus: 'after using "Remove me" (unmarked/?/button): focus fell to <body>',
    SlowListDropsFocus: 'after using "Second" (unmarked/?/menuitem): focus fell to <body>',
    CoveredAfterChoice: 'using "Choose" again was not possible: the browser could not press it',
    NotOfferedAgainOutlived: 'notOfferedAgain declares "unmarked/? Choose", but using it again offered everything',
    ThirdNotOfferedAgainOutlived: 'notOfferedAgain declares "unmarked/? Shape", but using it again offered everything',
    NotOfferedAgainPastTheRun: 'notOfferedAgain declares "unmarked/? Choose", but the run ended before',
    NotOfferedAgainBeforeTheRunEnds: 'notOfferedAgain declares "unmarked/? Choose", but the run ended before',
    NotOfferedAgainBehindDialog: 'notOfferedAgain declares "unmarked/? Choose", but the run ended before',
    NotOfferedAgainPastDialog: 'notOfferedAgain declares "unmarked/? Choose", but the run ended before',
    NotOfferedAgainAtTheLimit: 'notOfferedAgain declares "unmarked/? Choose", but the run ended before',
    NotOfferedAgainNeverChosen: 'notOfferedAgain declares "unmarked/? Open", but no choice closed what it opens',
    CoveredAfterChoiceForAReason: 'using "Choose" again was not possible: the browser could not press it',
    ChoicesNotOfferedAgain: 'using "Choose" again did not offer what a choice left unused there: unmarked/?/menuitem Second',
    MessageNotDeclared: 'after using "Other" (unmarked/?/button): printed "Something else"',
    DeclaredMessageNotPrinted: 'logs declares "Never printed" for "Quiet"',
    LateAnswerDropsFocus: 'after using "Delete" (unmarked/?/button): focus fell to <body>',
    SameTextTwoRegions: '"Saved" was announced 2 times',
    EscapeAsksFirstDropsFocus: 'after using "Discard" (unmarked/?/button): focus fell to <body>',
    EscapeClearsFirstDropsFocus: 'after using "Remove me" (unmarked/?/button): focus fell to <body>',
    PrefilledFieldDropsFocus: 'after using "Sage" (unmarked/?/option): focus fell to <body>',
    PrefilledFieldNoMatchDropsFocus: 'after using "Mint" (unmarked/?/option): focus fell to <body>',
    FirstLateMenuDropsFocus: 'after using "Second" (unmarked/?/menuitem): focus fell to <body>',
    SlowListBringsFocusDrop: 'after using "Brought" (unmarked/?/menuitem): focus fell to <body>',
    SlowlyJoinedListDropsFocus: 'after using "Brought" (unmarked/?/menuitem): focus fell to <body>',
    TurnedOffAfterChoice: 'using "Choose" again was not possible: it is turned off, so what a choice left unused there was never used: unmarked/?/menuitem Third',
    RemovedAfterChoice: 'using "Choose" again was not possible: it is no longer on the page, so what a choice left unused there was never used: unmarked/?/menuitem Third',
    MenuWhileHoveredDropsFocus: 'after using "Second" (unmarked/?/menuitem): focus fell to <body>',
    AnotherMenuInItsPlace: 'using "Choose" again was not possible: it is no longer on the page, so what a choice left unused there was never used: unmarked/?/menuitem Second',
    PlainLateMenuDropsFocus: 'after using "Second" (unmarked/?/menuitem): focus fell to <body>',
    MenuNeverOpens: 'after using "Choose" (unmarked/?/button): nothing opened within 3 seconds',
    CoveredFromTheStartForAReason: 'notOfferedAgain declares "unmarked/? Choose", but the browser could not press it',
    HoveredRowRemoved: 'using "Choose" again was not possible: it is no longer on the page, so what a choice left unused there was never used: unmarked/?/menuitem Second',
    RenamedMenuDropsFocus: 'after using "Second" (unmarked/?/menuitem): focus fell to <body>',
    CoveredForAMomentDropsFocus: 'after using "Second" (unmarked/?/menuitem): focus fell to <body>',
    WayBackTurnedOff: 'using "Actions" again offered "unmarked/?/menuitem Delete" turned off, so what a choice left unused there was never used',
    ListJoinsDialogChoiceDropsFocus: 'after using "Sage" (unmarked/?/option): focus fell to <body>',
    NamesakeOfARemovedButton: 'using "Choose" again was not possible: it is no longer on the page',
    NotOfferedAgainStaysOpen: 'notOfferedAgain declares "unmarked/? Open", but no choice closes what it opens',
    NotOfferedAgainMisspelt: 'notOfferedAgain declares "unmarked/? Chose", but no control has that name',
    NotOfferedAgainMisspeltPastDialog: 'notOfferedAgain declares "unmarked/? Chose", but no control the run saw has that name',
    SameTextTwoRegionsLate: '"Saved" was announced 2 times',
    SameTextOwnAnnouncerLate: '"Saved" was announced 2 times',
  }))("on $id", async (entry) => {
    expect(await actionProblems(entry)).toContain(entry.expected);
  }, 60_000);

  it.each(brokenFor({ NotOfferedAgainForAReason: "", ThreeNotOfferedAgainForAReason: "", NotOfferedAgainPastTheLimit: "", NotOfferedAgainAfterOthers: "", NotOfferedAgainOnceConfirmed: "", NotOfferedAgainTurnedOff: "", NotOfferedAgainAfterTheSecond: "", NotOfferedAgainAfterTheSecondInDialog: "", NotOfferedAgainInDialogThatStays: "", NotOfferedAgainBesideItsNamesake: "", OneNotOfferedAgainForAReason: "", OneNotOfferedAgain: "", NotOfferedAgainInRebuiltRows: "", NotOfferedAgainBesideARowLikeIt: "", NotOfferedAgainAnotherInItsPlace: "", NotOfferedAgainAfterOneThatRemovesIt: "", WayBackAtTheLimit: "" }))("and pass $id, whose menu or dialog may hold back a choice", async (entry) => {
    expect(await actionProblems(entry)).toBe("");
  }, 60_000);

  it.each(brokenFor({
    NotOfferedAgainPastTheRun: "unmarked/?/button Button 60",
    EscapeAsksOnce: "unmarked/?/button Discard",
    NotOfferedAgainPastDialog: "unmarked/?/button Choose",
    CoveredFromTheStart: "unmarked/?/button Save",
  }))("and list what the run left unused on $id", async (entry) => {
    expect((await useStory(entry)).unused).toContain(entry.expected);
  }, 60_000);

  it.each(brokenFor({
    NotOfferedAgainOnlyWhenWide: "",
    NotOfferedAgainMisspelt: 'notOfferedAgain declares "unmarked/? Chose", but no control has that name',
  }))("and judge a declaration at the widths that show its button, on $id", async (entry) => {
    const narrow = await useStory(entry);
    expect(narrow.problems).toEqual([]);
    expect(narrow.unshown).toHaveLength(1);
    expect(unshownAtEveryWidth(entry.id, 390, narrow.unshown)).toEqual([]);
    await endStories();
    await page.viewport(1280, 800);
    const wide = await useStory(entry);
    expect([...wide.problems, ...unshownAtEveryWidth(entry.id, 1280, wide.unshown)].join("\n")).toContain(entry.expected);
    if (entry.expected === "") expect([...wide.problems, ...wide.unshown]).toEqual([]);
  }, 60_000);
});

it("gives the page to the next test only once its actions check has stopped", async () => {
  expect(await handedOverOnPress((Story) => actionProblems({ id: "Test/EndsActions", parameters: {}, Story }))).toEqual([]);
});
