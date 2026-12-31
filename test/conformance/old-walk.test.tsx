import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { ReactionBar } from "@/registry/ouro/components/ouro/reaction-bar/reaction-bar";
import { AFTER_ACTION_MS, announce, announceIndependent } from "@/registry/ouro/lib/ouro/announce";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";
import { openPopupSelector } from "@/registry/ouro/lib/ouro/testing/popups";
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
// first, and each Escape goes back to the one under it. What a choice left has to be offered again,
// unless the story says why it is not (`parameters.conformance.notOfferedAgain`).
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

/** Whether a control is shown: not inert and not hidden from assistive tech. */
function shown(control: Element): boolean {
  if (!isVisible(control) || control.closest('[inert], [aria-hidden="true"]')) return false;
  const box = control.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
}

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

/** Selects what a field holds, so the next character typed replaces it. */
function selectText(control: HTMLElement): void {
  if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) control.select();
  else getSelection()?.selectAllChildren(control);
}

/**
 * Uses a control once, as a person would. Resolves false when the browser could not reach it (covered by something
 * else). With `over`, a field's text is typed over, not added to: the same text opens the same list again.
 */
async function operate(control: HTMLElement, over = false): Promise<boolean> {
  const current = storyTurn();
  const role = controlRole(control);
  const editable = control.matches('input:not([type="checkbox"], [type="radio"], [type="range"], [type="file"], [type="button"], [type="submit"], [type="reset"]), textarea, [contenteditable]');
  if (clipped(control)) {
    control.focus();
    if (over && editable) selectText(control);
    await userEvent.keyboard(arrowed.has(role) ? "{ArrowRight}" : editable ? "a" : "{Enter}");
    return true;
  }
  try {
    await userEvent.click(control, { timeout: 2000 });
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

/** A control that opened a popup, and what the run has used in that popup so far. */
interface PopupOpener {
  control: HTMLElement;
  /** How to find it again when the page has built another in its place, as an item of a reopened menu is. */
  key: string;
  /** The controls that were on the page with it, for a story that declares it: none of them was built in its place. */
  beside: WeakSet<Element>;
  /** How a declaration names it. */
  exit: string;
  /** The opener of the popup it is in itself. */
  parent: PopupOpener | undefined;
  /** How many controls of each key were used in its popup, however often that opened. */
  done: Map<string, number>;
  /** What a choice left unused in its popup, by key and identity, until it is offered again or something new there is used. */
  left: Map<string, string>;
  /** Whether a choice closed its popup and nothing has looked at what it offers since: the choice can have brought another. */
  closed: boolean;
  /** Whether it was pressed again since that choice. */
  retried: boolean;
  /** Whether that press could not reach it. */
  covered: boolean;
  /** Whether its popup, once a choice had closed it, was not offered again in full: a press opened nothing, or something left was missing. */
  withheld: boolean;
  /** Whether a press since the last such choice brought its popup back with everything that was left. */
  offered: boolean;
  /** Whether a press after any such choice did. */
  everOffered: boolean;
  /** The openers in or past its popup it was pressed again to reach, each until a choice leaves something in that one's popup again. */
  sought: Set<PopupOpener>;
}

const controlKey = (control: HTMLElement) => `${identity(control)} ${accessibleName(control)}`;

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

  get open(): readonly Popup[] {
    return this.#levels;
  }
}

/** The openers whose popup a choice closed, `opener` itself and each one in or past its popup, that a press of it has not looked for yet. */
function wantedPast(opener: PopupOpener, openers: PopupOpener[]): PopupOpener[] {
  const past = new Set([opener]);
  // A set visits what is added to it on the way, and an opener that leads back to itself once.
  for (const at of past) for (const other of openers) if (other.parent === at) past.add(other);
  return [...past].filter((other) => other.closed && !other.retried && !opener.sought.has(other));
}

/** What a press of `opener` has to offer on the way to `wanted`: what a choice left in its own popup, but for parts the run has used `enough` of, or the next opener towards `wanted`. */
function offersTowards(opener: PopupOpener, wanted: PopupOpener, enough: (part: string) => boolean): string[] {
  if (wanted === opener) return [...opener.left].filter(([, part]) => !enough(part)).map(([key]) => key);
  let at = wanted;
  while (at.parent && at.parent !== opener) at = at.parent;
  return [at.key];
}

/** The opener in the popup `parent` opened, or on the page, to press again for what a choice left in its popup or past it, on the control the page shows for it now. */
function openerToPressAgain(openers: PopupOpener[], parent: PopupOpener | undefined, scope: ParentNode): PopupOpener | undefined {
  const controls = collectControls(scope).filter((control): control is HTMLElement => control instanceof HTMLElement && usable(control));
  return openers.find((opener) => {
    if (wantedPast(opener, openers).length === 0) return false;
    if (!opener.control.isConnected && opener.parent === parent) {
      const rebuilt = controls.find((control) => controlKey(control) === opener.key && !openers.some((other) => other.control === control));
      if (rebuilt) opener.control = rebuilt;
    }
    return controls.includes(opener.control);
  });
}

/** What the check finds for one story: each action after which focus was lost or a message was heard twice. */
function actionProblems(entry: StoryEntry): Promise<string[]> {
  return storyRun(`the actions check of ${entry.id}`, (current) => actionProblemsInTurn(entry, current));
}

async function actionProblemsInTurn({ Story, parameters }: StoryEntry, current: () => boolean): Promise<string[]> {
  const declared: ConformanceParameters = parameters.conformance ?? {};
  const host = await renderStory(Story);
  layOut(host, parameters);
  await settle();
  const used = new Set<Element>();
  const counts = new Map<string, number>();
  const problems: string[] = [];
  const exited = new Set<string>();
  const pressed = new Set<string>();
  const logs = declared.logs ?? {};
  const logged = new Set<string>();
  // Mocked only for a story that declares a message: any other story's fails its test by itself.
  const warn = declared.logs ? vi.spyOn(console, "warn").mockImplementation(() => {}) : undefined;
  const openers: PopupOpener[] = [];
  const openedBy = new WeakMap<Popup, PopupOpener>();
  const levels = new PopupLevels();
  // A story that says a popup is not offered again is used in full, so that every choice in it can show whether that is so.
  const enough = (part: string) => !declared.notOfferedAgain && (counts.get(part) ?? 0) >= perPart;
  const untouched = (scope: ParentNode) => collectControls(scope).filter((control): control is HTMLElement => control instanceof HTMLElement && !used.has(control) && usable(control));
  const unused = (scope: ParentNode) => untouched(scope).filter((control) => !enough(identity(control)));
  let step = 0;
  for (; step < maxActions; step++) {
    // Its test has ended, by running out of time: what is on the page now is the next test's to use.
    if (!current()) return problems;
    levels.update();
    for (const { control, exit, beside } of openers) {
      if (!declared.notOfferedAgain?.[exit] || !control.isConnected) continue;
      for (const part of collectControls(document.body)) if (part !== control) beside.add(part);
    }
    const popup = levels.open.at(-1);
    const scope = popup ? levels.rootOf(popup) : document.body;
    const inside = popup ? openedBy.get(popup) : undefined;
    const pool = unused(scope);
    // What is new comes first, so opening a popup again never takes an action from a control no action has used.
    const again = pool.length === 0 ? openerToPressAgain(openers, inside, scope) : undefined;
    const wanted = again && wantedPast(again, openers)[0];
    const control = pool[0] ?? again?.control;
    const name = control ? accessibleName(control) : "Escape";
    const action = control ? `using "${name}" (${identity(control)})${again ? " again" : ""}` : "pressing Escape";
    if (!control && !popup) break;
    const key = control ? controlKey(control) : "";
    const before = [...levels.open];
    const announcements = watchAnnouncements();
    const wasBusy = busy(control);
    const components = componentsOf(control);
    try {
      if (control) {
        used.add(control);
        pressed.add(exitKey(control, name));
        if (again) {
          if (wanted === again) again.retried = true;
          else again.sought.add(wanted!);
        } else {
          counts.set(identity(control), (counts.get(identity(control)) ?? 0) + 1);
          inside?.done.set(key, (inside.done.get(key) ?? 0) + 1);
          if (inside) Object.assign(inside, { left: new Map<string, string>(), closed: false });
        }
        // Read before the press, which may take the popup away. A part the run has used enough of counts: it can still be offered again or not.
        const leaves = new Map(before.map((level) => [level, new Map(untouched(levels.rootOf(level)).map((part) => [controlKey(part), identity(part)]))]));
        const reached = await operate(control, again !== undefined);
        if (again) again.covered = !reached;
        if (!reached) continue;
        await actionSettled(control, components, wasBusy);
        const fresh = levels.update();
        // A popup, and what is in it, can load each time it opens.
        const end = performance.now() + 1000;
        while (again && fresh.length === 0 && performance.now() < end) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          fresh.push(...levels.update());
        }
        for (const level of before) {
          const opener = openedBy.get(level);
          const left = leaves.get(level)!;
          // A press that only led somewhere brings nothing new, so with nothing left its popup is not opened once more.
          if (!opener || levels.open.includes(level) || (again && [...left.values()].every(enough))) continue;
          Object.assign(opener, { left, closed: true, retried: false, offered: false });
          for (const other of openers) other.sought.delete(opener);
        }
        for (const next of fresh) {
          const known: PopupOpener | undefined = again ?? openers.find((opener) => opener.control === control);
          const opener: PopupOpener = known ?? { control, key, beside: new WeakSet<Element>(), exit: exitKey(control, name), parent: inside, done: new Map<string, number>(), left: new Map<string, string>(), closed: false, retried: false, covered: false, withheld: false, offered: false, everOffered: false, sought: new Set<PopupOpener>() };
          if (!known) openers.push(opener);
          openedBy.set(next, opener);
          // A popup is often built again each time it opens: what was used in it before counts as used in this one.
          const left = new Map(opener.done);
          const awaited = again && wanted ? offersTowards(again, wanted, enough) : [];
          const offers = () => new Set(collectControls(levels.rootOf(next)).map((part) => (part instanceof HTMLElement ? controlKey(part) : "")));
          while (awaited.length > 0 && levels.open.includes(next) && performance.now() < end) {
            const offered = offers();
            if (awaited.every((part) => offered.has(part))) break;
            await new Promise((resolve) => requestAnimationFrame(resolve));
            levels.update();
          }
          for (const part of collectControls(levels.rootOf(next))) {
            if (!(part instanceof HTMLElement)) continue;
            // Offered again, if only to say it cannot be used now.
            opener.left.delete(controlKey(part));
            const times = left.get(controlKey(part)) ?? 0;
            if (times === 0) continue;
            left.set(controlKey(part), times - 1);
            used.add(part);
          }
        }
        if (again && wanted === again) {
          if (fresh.length === 0 || again.left.size > 0) again.withheld = true;
          else again.offered = again.everOffered = true;
        }
      } else {
        await userEvent.keyboard("{Escape}");
        await actionSettled(undefined, []);
        levels.update();
      }
      for (const [message] of warn?.mock.calls.splice(0) ?? []) {
        const wanted = logs[name];
        if (control && wanted !== undefined && String(message).includes(wanted)) logged.add(name);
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
    // Escape goes back one popup at a time; one that closes none leaves nothing more to reach.
    if (!control && before.every((level) => levels.open.includes(level))) break;
  }
  for (const opener of openers) {
    const { control, exit, left, retried } = opener;
    // One of a part the run has used enough of was not looked for.
    const missing = [...left].filter(([, part]) => !enough(part)).map(([key]) => key);
    if (missing.length === 0) continue;
    const unmet = `what a choice left unused there was never used: ${missing.join(", ")}`;
    const reason = `(if it should not, say why in parameters.conformance.notOfferedAgain["${exit}"])`;
    // The openers that lead to it, itself first, and the first of them that was pressed for it and could not be.
    const way = [opener];
    for (const at of way) if (at.parent && !way.includes(at.parent)) way.push(at.parent);
    const blocked = way.find((at) => at.covered && (at === opener ? retried : at.sought.has(opener)));
    if (blocked) problems.push(`using "${accessibleName(blocked.control)}" again was not possible: the browser could not press it, as when something covers it, so ${blocked === opener ? "" : `"${opener.key}" was not reached and `}${unmet}`);
    else if (declared.notOfferedAgain?.[exit]) continue;
    else if (retried) problems.push(`using "${accessibleName(control)}" again did not offer what a choice left unused there: ${missing.join(", ")} ${reason}`);
    else {
      const led = way.find((at) => at !== opener && at.sought.has(opener));
      if (led) problems.push(`using "${accessibleName(led.control)}" again did not lead back to "${opener.key}", so ${unmet} ${reason}`);
    }
  }
  // The control itself, or what the page built in its place. Another that was on the page beside it is not that, whatever its name.
  const standIns = ({ control, key, beside }: PopupOpener) => (control.isConnected ? [control] : collectControls(document.body).filter((part) => part instanceof HTMLElement && !beside.has(part) && controlKey(part) === key));
  // One that can't be pressed any more keeps its reason. One that is not shown may only be hidden by an open popup or, at the limit, be in a popup the run had still to open again.
  const outOfReach = (opener: PopupOpener) => {
    const parts = standIns(opener);
    if (opener.covered || (parts.length > 0 && parts.every((part) => shown(part) && turnedOff(part)))) return true;
    return levels.open.length === 0 && !parts.some(usable) && (step < maxActions || !opener.parent);
  };
  const cutShort = step === maxActions || levels.open.length > 0;
  for (const key of Object.keys(declared.notOfferedAgain ?? {})) {
    const named = openers.filter(({ exit }) => exit === key);
    if (named.some((opener) => opener.withheld || (opener.closed && !opener.offered && outOfReach(opener)))) continue;
    const everOffered = named.some((opener) => opener.everOffered);
    const untried = named.some(({ closed, offered }) => closed && !offered);
    const unreached = named.length === 0 ? !pressed.has(key) : untried || !everOffered;
    if (cutShort ? unreached : untried && !everOffered) problems.push(`notOfferedAgain declares "${key}", but the run ended before using it again showed whether that is so: give it a story of its own, with fewer controls`);
    else if (everOffered) problems.push(`notOfferedAgain declares "${key}", but using it again offered everything: remove the declaration`);
    else if (named.length > 0) problems.push(`notOfferedAgain declares "${key}", but no choice closed what it opens: remove the declaration`);
    else problems.push(`notOfferedAgain declares "${key}", but no control the run used is it, or it opened nothing: remove the declaration`);
  }
  for (const key of Object.keys(declared.focusExit ?? {})) {
    if (!exited.has(key)) problems.push(`focusExit declares "${key}", but using it kept focus in the page (or no control is it): remove the declaration`);
  }
  for (const [name, message] of Object.entries(logs)) {
    if (!logged.has(name)) problems.push(`logs declares "${message}" for "${name}", but using it printed no such message: remove the declaration`);
  }
  return problems;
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
  beforeEach(async () => {
    await page.viewport(width, height);
  });

  it.each(conformanceStories)(
    "$id keeps focus in the page and announces each message once after every action",
    async (entry) => {
      expect((await actionProblems(entry)).join("\n")).toBe("");
    },
    60_000,
  );
});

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
    expect((await actionProblems(entry)).join("\n")).toContain(entry.expected);
  }, 60_000);

  it.each(brokenFor({ NotOfferedAgainForAReason: "", ThreeNotOfferedAgainForAReason: "", NotOfferedAgainPastTheLimit: "", NotOfferedAgainAfterOthers: "", NotOfferedAgainOnceConfirmed: "", NotOfferedAgainTurnedOff: "", NotOfferedAgainAfterTheSecond: "", NotOfferedAgainAfterTheSecondInDialog: "", NotOfferedAgainInDialogThatStays: "", NotOfferedAgainBesideItsNamesake: "", OneNotOfferedAgainForAReason: "", OneNotOfferedAgain: "", NotOfferedAgainInRebuiltRows: "", NotOfferedAgainBesideARowLikeIt: "", NotOfferedAgainAnotherInItsPlace: "", NotOfferedAgainAfterOneThatRemovesIt: "", WayBackAtTheLimit: "" }))("and pass $id, whose menu or dialog may hold back a choice", async (entry) => {
    expect((await actionProblems(entry)).join("\n")).toBe("");
  }, 60_000);

  it.each(brokenFor({WayBackAt44: "", WayBackAt45: "", WayBackAt46: "", WayBackAt47: "", WayBackAt48: "", WayBackAt49: "", WayBackAt50: "", WayBackAt51: "", WayBackAt52: "", WayBackAt53: "", WayBackAt54: "", WayBackAt55: "", WayBackAt56: "", WayBackAt57: "", WayBackAt58: "", WayBackAt59: "", NotOfferedAgainOnlyWhenWide: "" }))("and pass at the limit $id", async (entry) => {
    expect((await actionProblems(entry)).join("\n")).toBe("");
  }, 60_000);
});
