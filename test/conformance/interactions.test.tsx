import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { ReactionBar } from "@/registry/ouro/components/ouro/reaction-bar/reaction-bar";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";
import { openPopupSelector } from "@/registry/ouro/lib/ouro/testing/popups";
import { collectControls, controlRole } from "../controls.ts";
import { accessibleName, cleanupStories, isVisible, openPopup, renderStory, settle, type ConformanceParameters, type StoryEntry } from "../stories.tsx";
import { brokenFor, conformanceStories, describeElement, layOut } from "./harness.ts";

// Focus and announcements after every action. Each story's controls are used one after another
// as a person would: a press on each button, link, checkbox, tab or option (Enter for one shown
// only to screen readers), a character typed into each field, an arrow key on each slider and
// scrollable region, and Escape for each popup the actions open, once its own controls are used.
// A choice that closes its popup leaves the rest of it unused, so once the page has nothing new,
// what opened that popup is pressed again, until the popup too has nothing new (#7691).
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

/** Whether a control can be used now: shown, enabled, not inert and not hidden from assistive tech. */
function usable(control: Element): boolean {
  if (!isVisible(control) || control.closest('[inert], [aria-hidden="true"]')) return false;
  if (control.matches(':disabled, [aria-disabled="true"], [data-disabled]')) return false;
  const box = control.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
}

/** Whether a control is shown to screen readers only: clipped to a pixel, so no pointer can reach it. */
function clipped(control: Element): boolean {
  const box = control.getBoundingClientRect();
  return box.width <= 1 || box.height <= 1;
}

const typed = new Set(["textbox", "searchbox", "combobox", "spinbutton"]);
const arrowed = new Set(["slider", "generic"]);

/** Uses a control once, as a person would. Resolves false when the browser could not reach it (covered by something else). */
async function operate(control: HTMLElement): Promise<boolean> {
  const role = controlRole(control);
  const editable = control.matches('input:not([type="checkbox"], [type="radio"], [type="range"], [type="file"], [type="button"], [type="submit"], [type="reset"]), textarea, [contenteditable]');
  if (clipped(control)) {
    control.focus();
    await userEvent.keyboard(arrowed.has(role) ? "{ArrowRight}" : editable ? "a" : "{Enter}");
    return true;
  }
  try {
    await userEvent.click(control, { timeout: 2000 });
  } catch {
    return false;
  }
  if (typed.has(role) && editable) await userEvent.keyboard("a");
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
afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupStories();
});

/**
 * Waits, up to a second, for the shared announcer to write what an action asked of it. It writes about 100 ms after
 * the call, and clears its text until then, so an empty announcer means a write still pending (or cancelled). A write
 * that came late, after the next action's watch began, was heard in both (#1431: "Loading" twice).
 */
async function announcerWritten(): Promise<void> {
  const end = performance.now() + 1000;
  while (performance.now() < end) {
    const region = document.querySelector("[data-ouro-announcer]");
    if (!region || region.textContent !== "") return;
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

async function actionSettled(control?: HTMLElement, wasBusy = false): Promise<void> {
  // An optimistic press stays usable while its answer is pending. Keep that answer
  // under this watch, not the next press's (whose click clears the previous refusal).
  // The pending marker distinguishes an action from a story's static loading state.
  const pending = control?.closest('[data-ouro-pending][aria-busy="true"]');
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
  /** How many controls of each key were used in its popup, however often that opened. */
  done: Map<string, number>;
  /** Whether a choice closed its popup, so what is left there still has to be used. */
  again: boolean;
}

const controlKey = (control: HTMLElement) => `${identity(control)} ${accessibleName(control)}`;

const openPopups = () => new Set(document.querySelectorAll(openPopupSelector));

/** The opener under `scope` whose popup a choice closed, on the control the page shows for it now. */
function openerToPressAgain(openers: PopupOpener[], scope: ParentNode): PopupOpener | undefined {
  const controls = collectControls(scope).filter((control): control is HTMLElement => control instanceof HTMLElement && usable(control));
  return openers.find((opener) => {
    if (!opener.again) return false;
    if (!opener.control.isConnected) {
      const rebuilt = controls.find((control) => controlKey(control) === opener.key && !openers.some((other) => other.control === control));
      if (rebuilt) opener.control = rebuilt;
    }
    return controls.includes(opener.control);
  });
}

/** What the check finds for one story: each action after which focus was lost or a message was heard twice. */
async function actionProblems({ Story, parameters }: StoryEntry): Promise<string[]> {
  const declared: ConformanceParameters = parameters.conformance ?? {};
  const host = await renderStory(Story);
  layOut(host, parameters);
  await settle();
  const used = new Set<Element>();
  const counts = new Map<string, number>();
  const problems: string[] = [];
  const exited = new Set<string>();
  const logs = declared.logs ?? {};
  const logged = new Set<string>();
  // Mocked only for a story that declares a message: any other story's fails its test by itself.
  const warn = declared.logs ? vi.spyOn(console, "warn").mockImplementation(() => {}) : undefined;
  const openers: PopupOpener[] = [];
  const openedBy = new WeakMap<Element, PopupOpener>();
  for (let step = 0; step < maxActions; step++) {
    const popup = openPopup();
    const pool = collectControls(popup ?? document.body).filter(
      (control): control is HTMLElement => control instanceof HTMLElement && !used.has(control) && (counts.get(identity(control)) ?? 0) < perPart && usable(control),
    );
    // What is new comes first, so opening a popup again never takes an action from a control no action has used.
    const again = pool.length === 0 ? openerToPressAgain(openers, popup ?? document.body) : undefined;
    const control = pool[0] ?? again?.control;
    const name = control ? accessibleName(control) : "Escape";
    const action = control ? `using "${name}" (${identity(control)})${again ? " again" : ""}` : "pressing Escape";
    if (!control && !popup) break;
    const key = control ? controlKey(control) : "";
    const shown = openPopups();
    const inside = popup ? openedBy.get(popup) : undefined;
    const announcements = watchAnnouncements();
    const wasBusy = busy(control);
    try {
      if (control) {
        used.add(control);
        if (again) {
          again.again = false;
          // A field opened its list by what was typed in it: replaced, not added to, the same text opens the same list.
          if (control instanceof HTMLInputElement) control.select();
        } else {
          counts.set(identity(control), (counts.get(identity(control)) ?? 0) + 1);
          inside?.done.set(key, (inside.done.get(key) ?? 0) + 1);
        }
        if (!(await operate(control))) continue;
      } else {
        await userEvent.keyboard("{Escape}");
      }
      await actionSettled(control, wasBusy);
      const next = openPopup();
      if (control && inside && popup && !openPopups().has(popup)) inside.again = true;
      if (control && next && !shown.has(next)) {
        const known = again ?? openers.find((opener) => opener.control === control);
        const opener = known ?? { control, key, done: new Map<string, number>(), again: false };
        if (!known) openers.push(opener);
        openedBy.set(next, opener);
        // A popup is often built again each time it opens: what was used in it before counts as used in this one.
        const left = new Map(opener.done);
        for (const part of collectControls(next)) {
          if (!(part instanceof HTMLElement)) continue;
          const times = left.get(controlKey(part)) ?? 0;
          if (times === 0) continue;
          left.set(controlKey(part), times - 1);
          used.add(part);
        }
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
    if (!control && openPopup() === popup) break;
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
      const finished = actionSettled(button).then(() => heard.stop());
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
    LateAnswerDropsFocus: 'after using "Delete" (unmarked/?/button): focus fell to <body>',
    SameTextTwoRegions: '"Saved" was announced 2 times',
  }))("on $id", async (entry) => {
    expect((await actionProblems(entry)).join("\n")).toContain(entry.expected);
  });
});
