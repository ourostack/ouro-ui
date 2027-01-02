import { composeStories, setProjectAnnotations } from "@storybook/react";
import type { ComponentType } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import "../../app.css";
import { lastInput } from "@/registry/ouro/lib/ouro/last-input";
import { OuroProvider } from "@/registry/ouro/lib/ouro/ouro-provider";
import type { RunResult } from "../probe/probe";
import { fixtures } from "./motion-fixtures";
import { followHoverWaits, HOVER_MS } from "./hover-waits";
import { holdableSetInterval, type TimerFunction } from "./timers";

setProjectAnnotations([]);
const modules = import.meta.glob<Parameters<typeof composeStories>[0]>("../../registry/**/*.stories.tsx", { eager: true });
type Play = (context: { canvasElement: HTMLElement }) => Promise<void>;
const stories = new Map<string, { Story: ComponentType; play: Play | undefined; holdIntervals: boolean; playDeadlineMs?: number }>();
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
  // A fixture may give its play function a shorter deadline, so a test of the deadline is quick.
  const fixture = Story as ComponentType & { play?: Play; holdIntervals?: boolean; playDeadlineMs?: number };
  stories.set(name, { Story, play: fixture.play, holdIntervals: fixture.holdIntervals === true, ...(fixture.playDeadlineMs === undefined ? {} : { playDeadlineMs: fixture.playDeadlineMs }) });
}

const host = document.getElementById("root")!;
let root: Root | undefined;
document.addEventListener("click", (event) => (event.target as Element | null)?.closest?.("a[href]") && event.preventDefault());
// Before any handler: a form that stops its submit at the form (Ouro's Form does, so a sheet's form never submits the one it
// sits in) would otherwise post the page away, and the probe's watch with it.
document.addEventListener("submit", (event) => event.preventDefault(), { capture: true });
const frame = () => new Promise<number>((done) => requestAnimationFrame(done));
// A story that declares `ouroCheck.holdIntervals` moves on an interval for as long as it shows (RouteProgress's trickle).
// Its intervals run while the sweep interacts, and are held once it waits for the story to rest, as Ouro check holds them.
let holding = false;
// The story's own timers, so a change a story timed itself that lands as the sweep hovers is not put down to the hover; the
// sweep's own waits keep the timer taken before.
const setTimeoutNative = window.setTimeout.bind(window);
const clearTimeoutNative = window.clearTimeout.bind(window);
window.ouroFeel?.watchTimers();
const hoverWaits = followHoverWaits({
  nameOf: (element) => named.get(element)?.name,
  setTimer: window.setTimeout.bind(window) as TimerFunction,
  clearTimer: clearTimeoutNative,
  frame: () => frame(),
});
window.setInterval = holdableSetInterval(window.setInterval.bind(window), () => holding) as typeof window.setInterval;
const selector = "[data-ouro-control], button, a[href], summary, input:not([type=hidden]), select, textarea, [contenteditable=true], [tabindex], [role=button], [role=link], [role=checkbox], [role=radio], [role=switch], [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=option], [role=slider], [role=spinbutton], [role=combobox], [role=separator], [role=treeitem], [role=scrollbar], [role=textbox], [role=searchbox], [data-feel-drag]";

/** The body's children that hold a control a person can operate now, read once per task. */
let holders: Set<Element> | undefined;
function bodyHolders(): Set<Element> {
  if (holders) return holders;
  const found = new Set<Element>([host]);
  for (const control of controls()) {
    let node: Element = control;
    while (node.parentElement && node.parentElement !== document.body) node = node.parentElement;
    found.add(node);
  }
  queueMicrotask(() => (holders = undefined));
  return holders = found;
}

/**
 * Whether an element counts toward its siblings' places in a control's name. Base UI puts focus guards beside a trigger
 * while its popup is open, and the body holds elements that come and go apart from what a person sees (a live region made
 * once, a closed popup kept mounted); counting them would rename a control, so the body's children count only while they
 * hold a control a person can operate. A popup's portal inside another element counts the same way, open, leaving or kept
 * in the page while closed. A leaving popup's own Dismiss button goes with it, so it takes no place either.
 */
function counted(element: Element): boolean {
  if (element.hasAttribute("data-base-ui-focus-guard") || leavesWithPopup(element)) return false;
  if (element.hasAttribute("data-base-ui-portal") && element.parentElement !== document.body) return [...element.querySelectorAll(selector)].some(operable);
  return element.parentElement !== document.body || bodyHolders().has(element);
}

/**
 * The names the sweep has given since the story last rendered. A control keeps the name it was first found under for as
 * long as it stays in the page, so one that only moved (an input a new chip pushed along) is never taken for a new one;
 * a new control that would take a name another still holds gets a `~2`. A reused popup whose owning trigger changed (a
 * shared popover reopened from another trigger before its exit unmounted) is named under its new owner.
 */
let named = new WeakMap<Element, { name: string; owner?: WeakRef<Element> }>();
const holdersOf = new Map<string, WeakRef<Element>>();
function forgetNames(): void {
  named = new WeakMap();
  holdersOf.clear();
}

/** The trigger owning the body portal holding `element`, if any. */
function portalOwner(element: Element): Element | undefined {
  let node: Element | null = element;
  while (node && node.parentElement !== document.body) node = node.parentElement;
  return node && !node.contains(host) ? ownerOf(node) : undefined;
}

/** What is on its way out. A popup opened again during its exit keeps the exit's mark for a frame, and says it is open. */
const LEAVING = "[data-ending-style]:not([data-open])";

/**
 * Whether an element plays its exit (Base UI's `data-ending-style`) beside one that is not leaving, as a panel area holds
 * the panel it switches from beside the one it switches to for a few frames.
 */
function leavingBeside(element: Element): boolean {
  const leaving = element.closest(LEAVING);
  return !!leaving?.parentElement && [...leaving.parentElement.children].some((sibling) => sibling !== leaving && !sibling.matches(LEAVING));
}

function describe(element: Element): string {
  const known = named.get(element);
  let currentOwner: Element | undefined;
  if (known !== undefined) {
    if (known.owner === undefined) return known.name;
    currentOwner = portalOwner(element);
    if (currentOwner === undefined || known.owner.deref() === currentOwner) return known.name;
    if (holdersOf.get(known.name)?.deref() === element) holdersOf.delete(known.name);
  }
  const activeOwner = currentOwner ?? portalOwner(element);
  let name = place(element);
  for (let copy = 2; ; copy++) {
    // A name is free again once its holder is gone, or is no control a person can operate (a closing popup's choice). One
    // shown disabled keeps its name, since it answers to that name once it is enabled. A control in a panel leaving beside
    // the one that replaces it, or a leaving popup's Dismiss button, keeps its name while it is in the page, so the new
    // panel's or popup's control in the same place is told from it.
    const holder = holdersOf.get(name)?.deref();
    if (!holder || holder === element || (!operable(holder) && !shownDisabled(holder) && !(holder.isConnected && (leavingBeside(holder) || leavesWithPopup(holder))))) break;
    name = `${place(element)}~${copy}`;
  }
  named.set(element, activeOwner ? { name, owner: new WeakRef(activeOwner) } : { name });
  holdersOf.set(name, new WeakRef(element));
  return name;
}

/** What a person operates: an HTML element, or an SVG one that takes focus or a role (a chart's plot). */
type Control = HTMLElement | SVGElement;

/**
 * The control a name stands for. A name with a `~2` was given while another control held its place; once no control has
 * that name, the control in that place answers to it. The owner's name in a popup's is not loosened that way,
 * so what a fresh page draws under a renamed trigger does not answer to the names its choices had. Not told apart here:
 * another trigger that comes to have the very name the first one had, and a choice already exercised that is then found
 * again under its trigger's new name, which can be counted under both.
 */
function find(target: string): Control | undefined {
  const all = controls();
  const exact = all.find((control) => describe(control) === target);
  const base = /^(.*)~\d+$/.exec(target)?.[1];
  return exact ?? (base === undefined ? undefined : all.find((control) => place(control) === base));
}

// How many owners deep a name is being built, so panels that own each other end in a place.
let ownerDepth = 0;
/** The controls that own a panel, by the panel's id, read once per task: each control's `aria-controls`. */
let owners: Map<string, Element> | undefined;
function ownersById(): Map<string, Element> {
  if (owners) return owners;
  const found = new Map<string, Element>();
  for (const control of controls()) for (const id of control.getAttribute("aria-controls")?.split(/\s+/) ?? []) if (id && !found.has(id)) found.set(id, control);
  queueMicrotask(() => (owners = undefined));
  return owners = found;
}

/**
 * Whether an element is held off with a reason: `aria-disabled`, in the page, with a box, drawn and in no popup on its way
 * out, as a composer's Send is with nothing to send. It takes keyboard focus and shows its tooltip, but the sweep does not
 * exercise it.
 */
function heldOff(element: Element): boolean {
  return element.getAttribute("aria-disabled") === "true" && shownDisabled(element);
}

/** Whether a control is one a person sees but cannot use yet: disabled, with a box, drawn and in no popup on its way out. */
function shownDisabled(element: Element): boolean {
  if (!element.matches(":disabled, [aria-disabled=true], [data-disabled]") || !element.isConnected) return false;
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return rect.width > 0 && rect.height > 0 && !element.closest(`[inert], [aria-hidden=true], ${LEAVING}`) && style.visibility !== "hidden" && style.display !== "none" && element.checkVisibility();
}

/** Whether a control holds its own menu, popover or dialog open, as Tooltip judges it: such a control's tooltip stays shut. */
function ownPopupOpen(element: Element): boolean {
  const haspopup = element.getAttribute("aria-haspopup");
  return element.getAttribute("aria-expanded") === "true" && haspopup !== null && haspopup !== "false";
}

/**
 * The control that owns a panel: one whose `aria-controls` names the panel, or the control the panel's
 * `aria-labelledby` names (its trigger). A menu, a tab's panel or a navigation menu's popup is drawn in a spot another
 * trigger's panel may use too, so the controls in it are named by its owner rather than by that spot.
 */
function ownerOf(node: Element): Element | undefined {
  // A tooltip in the body is its open trigger's, one held off with a reason too: tooltips different triggers draw in the same spot are told apart.
  // A trigger whose own menu or popover is open says so in the same words, and keeps its tooltip shut meanwhile.
  if (node.parentElement === document.body && node.querySelector('[data-ouro="tooltip"]')) {
    const open = [...document.querySelectorAll("[data-base-ui-tooltip-trigger][data-popup-open]")].filter((trigger) => !node.contains(trigger) && !ownPopupOpen(trigger));
    const [only] = open;
    if (open.length === 1 && only && only.matches(selector) && (operable(only) || heldOff(only))) return only;
  }
  const byControls = node.id ? ownersById().get(node.id) : undefined;
  if (byControls && !node.contains(byControls)) return byControls;
  for (const id of node.getAttribute("aria-labelledby")?.split(/\s+/) ?? []) {
    const label = id ? document.getElementById(id) : null;
    if (label && !node.contains(label) && label.matches(selector) && operable(label)) return label;
  }
  // A popup in the body that no control names is the one that says it opened it: the control whose `aria-haspopup` is the
  // popup's role and whose `aria-expanded` is true. So two sheets drawn in the same spot from different triggers, one still
  // leaving as the next opens, are told apart however long the first takes to go. With several, one inside another popup
  // (a menu opened from a sheet) opened it.
  if (node.parentElement === document.body && !node.contains(host)) {
    const roles = new Set([...node.querySelectorAll("[role]")].map((element) => element.getAttribute("role")));
    const openers = [...document.querySelectorAll('[aria-expanded="true"][aria-haspopup]')].filter((opener) => {
      const kind = opener.getAttribute("aria-haspopup") === "true" ? "menu" : opener.getAttribute("aria-haspopup");
      // A modal popup hides its opener from the rest of the page while it shows, so the opener need not be operable now.
      return !!kind && roles.has(kind) && !node.contains(opener) && opener.matches(selector);
    });
    const nested = openers.filter((opener) => !host.contains(opener));
    const owner = openers.length === 1 ? openers.at(0) : nested.length === 1 ? nested.at(0) : undefined;
    if (owner) return owner;
  }
  return undefined;
}

/**
 * Which row of a long list an element is, where the list says so: a MessageList's slot (its child's key) or a windowed
 * ConversationList's row (its conversation's id). Such a list draws only the rows near its view, so a row sits among
 * different siblings each time it scrolls, and a fresh render draws its rows a frame at a time.
 */
function rowIdentity(node: Element): string | undefined {
  const slot = node.getAttribute("data-ouro-message-list-slot");
  if (slot !== null) return slot;
  if (node.tagName === "LI" && node.hasAttribute("aria-posinset")) return node.querySelector(":scope > [data-chat-id]")?.getAttribute("data-chat-id") ?? undefined;
  return undefined;
}

/**
 * What a panel is named by: the name its owner keeps, or the owner's place while it has no name. So the panel of a field
 * that a chip's going moved has the name a fresh page, with the chip back, gives it, and the popups of two triggers never
 * share a name.
 */
function ownerName(owner: Element): string {
  const known = named.get(owner);
  if (!known || (known.owner && known.owner.deref() !== portalOwner(owner))) return place(owner);
  return known.name;
}

/**
 * A control's place: each element from the story's root to it, with its Ouro part and its place among its siblings, or a
 * long list's row by which row it is (`@<key>`); from the nearest panel a control owns, the owner's name instead of the
 * panel's place (`<owner>⇢panel>…`).
 */
function place(element: Element): string {
  // A part its component holds once (a field's clear button) is named by the component and the part, wherever in the
  // component it sits, so chips that come and go before it do not rename it.
  const control = element.getAttribute("data-ouro-control");
  const part = element.getAttribute("data-ouro-part");
  const root = control && part ? element.parentElement?.closest("[data-ouro]") : undefined;
  if (root && control && part) {
    // A copy that is leaving, or goes with a popup that is, does not count.
    const same = [...root.querySelectorAll(`[data-ouro-control="${CSS.escape(control)}"][data-ouro-part="${CSS.escape(part)}"]`)]
      .filter((other) => other === element || !leaves(other));
    if (same.length === 1) return `${place(root)}>…>${element.tagName.toLowerCase()}[${control}:${part}]`;
  }
  const parts: string[] = [];
  for (let node: Element | null = element; node && node !== host && node !== document.body; node = node.parentElement) {
    const owner = ownerDepth < 8 ? ownerOf(node) : undefined;
    if (owner) {
      ownerDepth++;
      try {
        return `${ownerName(owner)}⇢${[node.tagName.toLowerCase(), ...parts].join(">")}`;
      } finally {
        ownerDepth--;
      }
    }
    const ouro = node.getAttribute("data-ouro-control");
    const part = node.getAttribute("data-ouro-part");
    const row = rowIdentity(node);
    if (row !== undefined) {
      // What would end the segment or the name (`>`, `⇢`, a `~2`) is written escaped.
      parts.unshift(`${node.tagName.toLowerCase()}${ouro ? `[${ouro}${part ? `:${part}` : ""}]` : ""}@${row.replace(/[%>~⇢\s]/gu, (mark) => encodeURIComponent(mark))}`);
      continue;
    }
    // A popup in the body is named by the Ouro component it holds, and counted only among popups of that component, so a
    // toast that comes and goes does not rename a menu beside it.
    const kind = node.parentElement === document.body ? `{${componentIn(node)}}` : "";
    // A sibling playing its exit (a panel area's panel leaving beside the one it switched to) takes no place, so the new
    // panel's controls have the names they keep once it has gone.
    const siblings = node.parentElement ? [...node.parentElement.children].filter((sibling) => sibling === node || (counted(sibling) && !sibling.matches(LEAVING))) : [node];
    const index = kind ? siblings.filter((sibling) => sibling === host || componentIn(sibling) === kind.slice(1, -1)).indexOf(node) : siblings.indexOf(node);
    parts.unshift(`${node.tagName.toLowerCase()}${kind}${ouro ? `[${ouro}${part ? `:${part}` : ""}]` : ""}:${index}`);
  }
  return parts.join(">");
}

/**
 * The Ouro component a popup in the body holds: its first control's, passing over what is leaving while something else is
 * not, so what shares a container with a leaving popup has the name it keeps once that popup has gone. A container whose only
 * other controls are no Ouro component's holds none, as it does then, in every state `nameAll` names a control in.
 */
function componentIn(popup: Element): string {
  const component = (control: Element | null) => control?.getAttribute("data-ouro-control") ?? "";
  const first = popup.querySelector("[data-ouro-control]");
  if (!first || !leaves(first)) return component(first);
  const staying = [...popup.querySelectorAll("[data-ouro-control]")].find((control) => !leaves(control));
  if (staying) return component(staying);
  return [...popup.querySelectorAll(selector)].some((control) => operable(control) || undrawn(control) || shownDisabled(control)) ? "" : component(first);
}

function controls(): Control[] {
  return [...document.querySelectorAll(selector)].filter(operable);
}

/** Recharts makes its chart tooltip's positioning wrapper focusable, but it is not itself a control. */
function chartTooltipWrapper(element: Element): boolean {
  return element.matches('div.recharts-tooltip-wrapper[tabindex="-1"]:not([role], [aria-haspopup], [contenteditable], [data-ouro-control], [data-feel-drag], [data-base-ui-tooltip-trigger])') &&
    !!element.querySelector(':scope > [data-ouro-chart-tooltip][role="status"]');
}

/** Whether an element matching the selector is one a person could operate but for what `operable` rules out. */
function present(element: Element): boolean {
  if (!element.isConnected || element.hasAttribute("data-base-ui-focus-guard") || chartTooltipWrapper(element)) return false;
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none" &&
    !element.matches(":disabled, [aria-disabled=true], [data-disabled], [inert], [type=hidden]") && !element.closest("[inert], [aria-hidden=true]");
}

/** An open popup: a menu, a listbox, a dialog or a positioned popup. */
const openPopup = '[role="menu"][data-open], [role="listbox"][data-open], [role="dialog"][data-open], [data-side][data-open]';

/**
 * The popups the story itself opened: those open when a fresh render was drawn, until the first change to their `data-open`
 * or their place in the page. A popup closed and opened again, even on the same node and before any observer ran, was
 * opened by whatever did it, not by the story.
 */
const storyPopups = new Set<Element>();
let storyWatch: MutationObserver | undefined;
const forgetChanged = (records: MutationRecord[]) => {
  for (const record of records) {
    // An added `data-open` (it was absent: the popup closed and opened again) or a removed one ends the story's opening;
    // the same value set again does not.
    if (record.type === "attributes" && (record.oldValue === null || !(record.target as Element).hasAttribute("data-open"))) storyPopups.delete(record.target as Element);
    for (const node of record.removedNodes) {
      for (const popup of [...storyPopups]) if (node === popup || node.contains(popup)) storyPopups.delete(popup);
    }
  }
};
async function markStoryPopups(): Promise<void> {
  storyWatch?.disconnect();
  storyPopups.clear();
  // A popup the story opens is marked once its opening has ended, not while it is still arriving: up to a second, and only
  // while a popup is arriving, so a fresh render with none open, or with one already open, costs no wait.
  const arriving = () => [...document.querySelectorAll("[data-starting-style]")].some((element) =>
    element.matches(openPopup) || !!element.closest(openPopup) || !!element.querySelector(openPopup) || element.matches('[role="presentation"][data-base-ui-inert]'));
  const by = performance.now() + 1000;
  while (arriving() && performance.now() < by) await frame();
  for (const popup of document.querySelectorAll(openPopup)) if (popup.getClientRects().length > 0) storyPopups.add(popup);
  storyWatch = new MutationObserver(forgetChanged);
  storyWatch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeOldValue: true, attributeFilter: ["data-open"] });
}

/** The control a name was given to, still in the page and drawn, but inert or hidden from assistive technology. */
function hiddenByModal(target: string): Element | undefined {
  const element = holdersOf.get(target)?.deref();
  if (!element?.isConnected || !element.closest("[inert], [aria-hidden=true]")) return undefined;
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none" ? element : undefined;
}

/**
 * Whether a control is the hidden Dismiss button Base UI puts right after a Combobox's popup, and that popup is playing its
 * exit: the button goes when the popup goes, though only the popup is marked as leaving. Any other control beside a leaving
 * popup still works, another popup's Dismiss button included.
 */
function leavesWithPopup(control: Element): boolean {
  if (!control.matches('[data-ouro-part="popup-dismiss"]')) return false;
  let popup = control.previousElementSibling;
  while (popup && !popup.matches("[data-side]")) popup = popup.previousElementSibling;
  return !!popup?.matches(LEAVING);
}

/** Whether a control is in what is on its way out, or leaves with it. */
const leaves = (control: Element) => !!control.closest(LEAVING) || leavesWithPopup(control);

/**
 * Whether a person can operate a control now: in the page, with a box, enabled, visible, drawn, and neither in a popup on
 * its way out nor leaving with one.
 */
function operable(control: Element): control is Control {
  if (!control.isConnected || !(control instanceof HTMLElement || control instanceof SVGElement) || chartTooltipWrapper(control)) return false;
  const rect = control.getBoundingClientRect();
  const style = getComputedStyle(control);
  // A popup playing its exit (Base UI's data-ending-style) is on its way out, and no one can operate what it holds. A
  // control in a panel hidden until found keeps a box, but the page does not draw it: a hit there is on the page around it.
  return rect.width > 0 && rect.height > 0 && !control.matches(":disabled, [aria-disabled=true], [data-disabled], [inert], [type=hidden]") &&
    !control.closest("[inert], [aria-hidden=true]") && !leaves(control) && style.visibility !== "hidden" && style.display !== "none" && control.checkVisibility();
}

/** Whether a control a person could operate is one the page does not draw: in a panel hidden until found. */
function undrawn(element: Element): boolean {
  return present(element) && !element.closest(LEAVING) && !element.checkVisibility();
}

/** What a control says about itself that its own press changes. */
const ownState = ["aria-expanded", "aria-pressed", "aria-checked", "aria-selected", "aria-current", "data-popup-open", "data-checked", "data-pressed", "data-state"];
const stateOf = (element: Element) => ownState.map((name) =>
  // A press elsewhere dismisses an open tooltip on a button, so data-popup-open changing on a tooltip-only trigger is no sign the press reached it.
  name === "data-popup-open" && element.hasAttribute("data-base-ui-tooltip-trigger") && !element.hasAttribute("aria-haspopup")
    ? null
    : element.getAttribute(name)
).join("\0");
/**
 * The press the sweep is judging: its control, what the control said about itself before it, and the elements in the page
 * before the first of the control's presses, so what that press brought (its popup's backdrop, which a person presses to
 * close it) is told from what was already there. The elements each press went to are collected as it is made.
 */
let armed: { element: Element; state: string; box: DOMRect } | undefined;
/** The control `arm` was asked for when it was not in the page. */
let armedFor: string | undefined;
let beforeFirst = new WeakSet<Element>();
// What each press went to, and whether it reached the control, judged as it is made, before the page answers it (a copy
// button that swaps its icon removes what the press went to).
const pressedOn: { on: Element; reached: boolean; x: number; y: number }[] = [];
for (const type of ["pointerdown", "click"]) {
  window.addEventListener(type, (event) => {
    const on = event.composedPath()[0];
    const { clientX: x, clientY: y } = event as MouseEvent;
    if (!event.isTrusted || !(on instanceof Element)) return;
    if (armed) pressedOn.push({ on, reached: reaches(armed.element, on) || !beforeFirst.has(on), x, y });
    else if (armedFor !== undefined) {
      const come = find(armedFor);
      pressedOn.push({ on, reached: !!come && reaches(come, on), x, y });
    }
  }, true);
}
/**
 * Starts judging a press of a control: what it says about itself now, and, before the first of its presses, which
 * elements are in the page. A control a modal hides from the rest of the page is judged all the same.
 */
function arm(target: string, first: boolean): void {
  const element = find(target) ?? holdersOf.get(target)?.deref();
  if (first) beforeFirst = new WeakSet(document.querySelectorAll("*"));
  pressedOn.length = 0;
  armed = element?.isConnected ? { element, state: stateOf(element), box: element.getBoundingClientRect() } : undefined;
  armedFor = armed ? undefined : target;
}
/**
 * Whether the press since `arm` reached its control: it went to the control, its label, what holds the control and no
 * other control, or what the control's first press brought, or it changed what the control says about itself. Otherwise,
 * where it went, and whether the control was already gone when the press was aimed (`absent`) and had not come back for it.
 */
function received(): { landed: boolean; wentTo?: string; absent?: boolean } {
  const was = armed;
  const wasFor = armedFor;
  armed = undefined;
  armedFor = undefined;
  const presses = pressedOn.splice(0);
  if (!was) return wasFor === undefined || presses.some(({ reached }) => reached) ? { landed: true } : { landed: false, wentTo: whereWent(presses[0]?.on), absent: true };
  if (presses.some(({ reached }) => reached) || stateOf(was.element) !== was.state) return { landed: true };
  const first = presses[0];
  return { landed: false, wentTo: `${whereWent(first?.on)}${first ? missed(was.element, first.x, first.y, first.on) : ""}` };
}

/** Where a press or a hover that missed its control went. */
function whereWent(first: Element | undefined): string {
  return !first ? "nothing" : first.isConnected ? describe(first) : `a ${first.tagName.toLowerCase()} no longer in the page`;
}

/** An element as the reason for a miss names it: its tag, and its Ouro part or slot when it has one. */
function label(element: Element): string {
  const part = element.getAttribute("data-ouro-part") ?? element.getAttribute("data-slot");
  return `${element.tagName.toLowerCase()}${part ? `[${part}]` : ""}`;
}

/** Whether a control's middle is out of view: outside the window, or clipped by a box around it. */
function outOfView(element: Element): boolean {
  const box = element.getBoundingClientRect();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  return x < 0 || y < 0 || x >= innerWidth || y >= innerHeight || clippedBy(element, x, y) !== undefined;
}

/** The first box around `control` whose overflow clips the point (x, y), or undefined when none does. */
function clippedBy(control: Element, x: number, y: number): Element | undefined {
  for (let node = control.parentElement; node && node !== document.body; node = node.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(node);
    if (overflowX === "visible" && overflowY === "visible") continue;
    const box = node.getBoundingClientRect();
    if ((overflowX !== "visible" && (x < box.left || x > box.right)) || (overflowY !== "visible" && (y < box.top || y > box.bottom))) return node;
  }
  return undefined;
}

/**
 * Why a pointer at (x, y) that went to `hit` missed `control`, in brackets, so a miss says what to fix: the control had left
 * the point, what holds it clips it there, it or what holds it is inert, takes no pointer events or is hidden (the browser hits what lies under it), or
 * something else is drawn over it.
 */
function missed(control: Element, x: number, y: number, hit: Element | null | undefined): string {
  if (!control.isConnected) return "";
  if (!holds(control, x, y)) return " (the control was no longer under the pointer)";
  const clip = clippedBy(control, x, y);
  if (clip) return ` (${label(clip)} around the control clips it there)`;
  for (let node: Element | null = control; node && node !== hit && node !== document.body; node = node.parentElement) {
    const who = node === control ? "the control" : `${label(node)} around the control`;
    if (node.hasAttribute("inert")) return ` (${who} is inert)`;
    const style = getComputedStyle(node);
    if (style.pointerEvents === "none") return ` (${who} takes no pointer events)`;
    if (style.visibility === "hidden") return ` (${who} is hidden)`;
  }
  return hit && hit.contains(control) ? " (the control was under the pointer, and the browser hit what holds it)" : " (it was drawn over the control)";
}

/**
 * The hover the sweep is judging, and what each move of the pointer since went to, judged as it is made: a hover reaches
 * its control only on the control, its label or what holds it and no other control, never on what lies under a control
 * no pointer can hit (a screen reader's close button, `pointer-events: none`).
 */
let hoverArmed: { target: string; element: Element | undefined } | undefined;
const movedOnto: { on: Element; reached: boolean; x: number; y: number }[] = [];
window.addEventListener("pointermove", (event) => {
  const on = event.composedPath()[0];
  if (hoverArmed && event.isTrusted && on instanceof Element) {
    const element = hoverArmed.element?.isConnected ? hoverArmed.element : find(hoverArmed.target);
    movedOnto.push({ on, reached: !!element && reaches(element, on), x: event.clientX, y: event.clientY });
  }
}, true);
/** Starts judging a hover of a control. */
function armHover(target: string): void {
  const element = find(target) ?? holdersOf.get(target)?.deref();
  movedOnto.length = 0;
  hoverArmed = { target, element: element?.isConnected ? element : undefined };
}
/**
 * Whether the hover since `armHover` reached its control: a move onto (x, y) went to it, or the pointer, resting at (x, y),
 * is on it now, as it is on a message's action bar that the hover itself showed under it. A move on the way there (out of
 * the way first) is not the hover. Otherwise, where it went, whether the control has moved off (x, y) or is still being
 * carried, or moving itself, with the pointer on its own component, as the toasts of a stack the pointer left fold back and
 * fan out again when it returns (each toast's own transform carries it), and whether it closed while the pointer was away (`gone`, as a hover-opened popup that unmounted or entered
 * its closing transition). One carried with the pointer off its component is not waited for: a popup a hover holds open (a
 * navigation menu's panel) closes while the pointer waits off it.
 */
function hovered(x: number, y: number): { landed: boolean; wentTo?: string; moved?: boolean; gone?: boolean } {
  const armed = hoverArmed;
  hoverArmed = undefined;
  const moves = movedOnto.splice(0).filter((move) => Math.hypot(move.x - x, move.y - y) < 1.5);
  if (!armed) return { landed: true };
  if (moves.some(({ reached }) => reached)) return { landed: true };
  const hit = document.elementFromPoint(x, y);
  const was = armed.element?.isConnected ? armed.element : find(armed.target);
  if (!was) return { landed: false, wentTo: whereWent(hit ?? moves[0]?.on), gone: true };
  if (hit && reaches(was, hit)) return { landed: true };
  const closing = !operable(was);
  const outermost = (element: Element) => {
    let root: Element | undefined;
    for (let node = element.closest("[data-ouro]"); node; node = node.parentElement?.closest("[data-ouro]") ?? null) root = node;
    return root;
  };
  const onIts = !!hit && !!outermost(was)?.contains(hit);
  const wentTo = moves[0]?.on ?? hit ?? undefined;
  return { landed: false, wentTo: `${whereWent(wentTo)}${missed(was, x, y, wentTo)}`, moved: !closing && (!holds(was, x, y) || (onIts && (carried(was) || slides(was)))), gone: closing };
}

/** Whether `holder` holds no control a person can operate now but `element`, what it holds, or what holds it. */
function holdsOnly(holder: Element, element: Element): boolean {
  for (const other of holder.querySelectorAll(selector)) {
    if (other !== element && !element.contains(other) && !other.contains(element) && operable(other)) return false;
  }
  return true;
}

/**
 * Whether a hit on `hit` reaches a control: on it, on what it holds, on its label, or on what holds it and no other
 * control (a slider's thumb around its input). A hit on what holds other controls too is on the page around it.
 */
function reaches(element: Element, hit: Element): boolean {
  return element.contains(hit) || !!labelOf(element)?.contains(hit) || (hit.contains(element) && holdsOnly(hit, element));
}

/** A control's label: the label around it, or the first that names it. */
function labelOf(element: Element): Element | null {
  return element.closest("label") ?? (element instanceof HTMLInputElement ? element.labels?.[0] ?? null : null);
}

/** Whether a control's box holds the point (x, y). */
function holds(element: Element, x: number, y: number): boolean {
  const box = element.getBoundingClientRect();
  return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
}

/** Whether a press at (x, y) lands on a control: on it, on what holds only it, or on its label. */
function lands(element: Element, x: number, y: number): boolean {
  const hit = document.elementFromPoint(x, y);
  return !!hit && reaches(element, hit);
}

function reachablePoint(element: Control): { x: number; y: number } | undefined {
  // A control the page does not draw (in a panel hidden until found) is not reached by a hit on what holds it: neither a
  // pointer nor focus reaches it there.
  if (!element.checkVisibility()) return undefined;
  // A point on the control, on what it holds, on its label, or on what holds it and no other control is taken first; then
  // a point on its label. A control a few pixels across (a card's own radio, visually hidden) is pressed on its label
  // first, as a person presses the card: a point at its edge rounds onto what lies beside it. A hit beside a visually
  // hidden control (a screen reader's close button), on what holds other controls too, is on the page around it; for any
  // other control such a hit is the last resort, and its press counts only if it reaches the control (`received`).
  const hidden = visuallyHidden(element);
  const label = labelOf(element);
  const own = element.getBoundingClientRect();
  const boxes = !label ? [element] : hidden || own.width < 4 || own.height < 4 ? [label, element] : [element, label];
  let beside: { x: number; y: number } | undefined;
  let onInner: { x: number; y: number } | undefined;
  for (const box of boxes) {
    const rect = box.getBoundingClientRect();
    for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.25], [0.5, 0.75], [0.15, 0.15], [0.85, 0.85]] as const) {
      const x = rect.x + rect.width * fx;
      const y = rect.y + rect.height * fy;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const hit = document.elementFromPoint(x, y);
      if (!hit) continue;
      if (reaches(element, hit)) {
        // A point on a control inside this one that opens a popup (a thumbnail in a scroller) opens it; a gap in the container is taken first.
        if (!within(element, hit)) return { x, y };
        onInner ??= { x, y };
        continue;
      }
      // A hit on an ancestor outside a clipping scroll box (such as the story wrapper above or below a list's scroller)
      // means the control is clipped there, not reachable beside it (#6276).
      if (box === element && !hidden && !beside && hit.contains(element) && !clippedBy(element, x, y)) beside = { x, y };
    }
  }
  return onInner ?? beside;
}

/** Whether `element`, a scroller, has `hit` on a control it holds that opens a popup (a thumbnail's viewer), which pressing there would open over it. */
function within(element: Element, hit: Element): boolean {
  if (element.scrollHeight <= element.clientHeight && element.scrollWidth <= element.clientWidth) return false;
  const inner = hit.closest(selector);
  return !!inner && inner !== element && element.contains(inner) && inner.hasAttribute("aria-haspopup") && operable(inner);
}

/**
 * Whether a control is visually hidden, as a skip link is until it takes focus and a screen reader's Dismiss button always
 * is: a box of 1 CSS px or less that clips what it holds. No pointer can reach it, so the keyboard pass does.
 */
function visuallyHidden(element: Control): boolean {
  // Only a settled box is judged: a control out of the page, or in a popup still opening or closing, is not hidden by design.
  if (!element.isConnected || element.closest("[data-starting-style], [data-ending-style]")) return false;
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return rect.width <= 1 && rect.height <= 1 && (style.clipPath !== "none" || (style.clip !== "auto" && style.clip !== "") || style.overflow !== "visible");
}

/**
 * Waits up to `REST_MS` for a control's box to settle: nothing on its way up the page animating, no popup around it opening
 * or closing, and two reads of its box agreeing. One that leaves the page meanwhile has settled too.
 */
async function settledBox(element: Element): Promise<void> {
  const box = () => { const rect = element.getBoundingClientRect(); return `${rect.x},${rect.y},${rect.width},${rect.height}`; };
  const start = performance.now();
  let last = box();
  while (performance.now() - start < REST_MS) {
    await frame();
    if (!element.isConnected) return;
    const now = box();
    let animating = false;
    for (let node: Element | null = element; node && !animating; node = node.parentElement) {
      animating = node.getAnimations().some((animation) => animation.playState === "running" && animation.effect?.getComputedTiming().iterations !== Infinity);
    }
    if (!animating && now === last && !element.closest("[data-starting-style], [data-ending-style]")) return;
    last = now;
  }
}

/** Waits until nothing finite animates and nothing is settling for 200ms, up to 4s: a delayed open (a tooltip's) included. */
async function rest(): Promise<void> {
  const start = performance.now();
  let quietSince = performance.now();
  while (performance.now() - start < 4000) {
    await frame();
    const moving = document.getAnimations().some((animation) => animation.effect?.getComputedTiming().iterations !== Infinity && animation.playState !== "finished") ||
      !!document.querySelector("[data-ouro-settling]") || !!window.ouroFeel?.judgingMotion();
    if (moving) quietSince = performance.now();
    else if (performance.now() - quietSince >= 200) return;
  }
}

/**
 * Buttons that became busy (`aria-busy="true"`) since the story rendered: work a press or a key started, such as a form's
 * save, whose end (a sheet that closes once it has saved) changes the page. One busy from its first render is no such work,
 * and a list busy with results on their way (a search) stays where it is, so the sweep goes on over it.
 */
const busyButton = 'button[aria-busy="true"], [role=button][aria-busy="true"]';
let becameBusy = new Set<Element>();
new MutationObserver((records) => {
  for (const record of records) {
    const nodes = record.type === "attributes" ? [record.target] : [...record.addedNodes];
    for (const node of nodes) {
      if (!(node instanceof Element)) continue;
      for (const element of [node, ...node.querySelectorAll(busyButton)]) if (element.matches(busyButton)) becameBusy.add(element);
    }
  }
}).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-busy"] });
/** How long the sweep waits for work a press or a key started to end before it goes on. */
const BUSY_MS = 5000;
/**
 * Waits up to `BUSY_MS` for work a press or a key started (an element that became busy) to end, then for the page to
 * rest, so the next step meets the page that work leaves (a sheet closed once its save ended), not one about to change
 * under it. Whether there was any.
 */
async function busyEnded(): Promise<boolean> {
  const busy = () => [...becameBusy].some((element) => element.isConnected && element.getAttribute("aria-busy") === "true");
  if (!busy()) return false;
  const start = performance.now();
  while (busy() && performance.now() - start < BUSY_MS) await frame();
  await rest();
  return true;
}

/** How long a story's play function may take before the sweep reports it unfinished: 15 s. */
const PLAY_DEADLINE_MS = 15_000;

/** How long the first look waits at most for the page to stop drawing controls of its own accord. */
const DRAWN_MS = 2000;
/** How long the sweep waits at most, after a press, for the page to stop drawing controls. */
const STILL_MS = 1000;

/**
 * Waits, up to `limit` ms, until the controls a person could operate have been the same elements for 3 frames and `quiet`
 * ms: what a page draws of its own accord after it mounts (a long conversation's rows past its view, a frame at a time after
 * its first paint) is in the sweep's first look, not drawn later outside any step's look. Whether the controls changed
 * while it waited, or a list held its rows back (hidden or owing its opening scroll) while it waited, so the page drew some
 * of its own accord whether or not a frame of it fell inside the wait.
 */
let bootOpen = false;

async function drawn(quiet = 100, limit = DRAWN_MS): Promise<boolean> {
  bootOpen = false;
  const booting = () => [...document.querySelectorAll("[data-ouro-message-list-content]")].some((content) =>
    getComputedStyle(content).visibility === "hidden" || content.closest("[data-ouro-scroll-owed]") !== null);
  const start = performance.now();
  let last: Element[] | undefined;
  let since = start;
  let still = 0;
  let drew = false;
  let held = false;
  const scrolls = () => [...document.querySelectorAll("[data-ouro-message-list-scroller]")].map((scroller) => scroller.scrollTop).join();
  let scrolled = scrolls();
  let scrolling = false;
  while (performance.now() - start < limit) {
    const now = [...document.querySelectorAll(selector)].filter(operable);
    // A list still holding its messages for its find, or owing its opening scroll, has not drawn what it will: its rows
    // are not yet the first look's, whatever the controls it shows so far.
    if (booting()) {
      held = true;
      last = now;
      since = performance.now();
      still = 0;
    } else if (last && now.length === last.length && now.every((element, index) => element === last![index]) && scrolls() === scrolled) {
      still += 1;
      scrolling = false;
      if (still >= 3 && performance.now() - since >= quiet) return drew || held;
    } else {
      const moved = scrolls();
      scrolling = moved !== scrolled;
      scrolled = moved;
      if (last && now.length !== last.length || last?.some((element, index) => element !== now[index])) drew = true;
      last = now;
      since = performance.now();
      still = 0;
    }
    await frame();
  }
  // Out of time with a list still holding, owing or making its opening scroll: the look is not the list's, and is said so.
  bootOpen = booting() || scrolling;
  return drew || held;
}

/**
 * Renders a story afresh, runs its play function, and waits for it to rest. Returns the play function's error, if any. What
 * is busy by then is the story's own state, not work the sweep started.
 */
async function mount(name: string): Promise<string | undefined> {
  const playError = await render(name);
  await frame();
  becameBusy = new Set();
  return playError;
}

async function render(name: string): Promise<string | undefined> {
  const story = stories.get(name);
  if (!story) throw new Error(`No story ${name}.`);
  holding = false;
  forgetNames();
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
    // A play function that never finishes is reported, rather than holding the story to its timeout.
    const deadline = story.playDeadlineMs ?? PLAY_DEADLINE_MS;
    const late = new Promise<"late">((resolve) => setTimeoutNative(() => resolve("late"), deadline));
    if (await Promise.race([story.play({ canvasElement: host }), late]) === "late") return `the play function did not finish in ${deadline / 1000} s`;
  } catch (error) {
    return String(error);
  }
  await rest();
  return undefined;
}

/** Waits for the finite animations running now to end, up to 1.5s; false when none was running. */
async function settleRunning(): Promise<boolean> {
  const moving = document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity && animation.playState === "running");
  if (moving.length === 0) return false;
  await Promise.race([Promise.all(moving.map((animation) => animation.finished.catch(() => {}))), new Promise((done) => setTimeoutNative(done, 1500))]);
  return true;
}

/** How long the sweep waits for a control's box to hold still before it presses it. */
const REST_MS = 1500;

/**
 * Waits, up to `REST_MS`, for focus to stay where it is for 3 frames. A popup places its own focus a frame or two after it
 * opens (a filterable menu's search, Base UI's initial focus), so a control in it is focused only once the popup has. A
 * popup playing its exit gives focus back as the exit ends (a lightbox to its thumbnail, whatever has focus by then), so
 * the wait starts once no popup is leaving, or nothing has moved for 2 frames, up to `REST_MS` as well.
 */
async function focusRests(): Promise<void> {
  const leaving = performance.now();
  for (let idle = 0; idle < 2 && document.querySelector("[data-ending-style]") && performance.now() - leaving < REST_MS;) {
    if (await settleRunning()) idle = 0;
    else {
      await frame();
      idle++;
    }
  }
  const start = performance.now();
  let at = document.activeElement;
  for (let still = 0; still < 3 && performance.now() - start < REST_MS;) {
    await frame();
    if (document.activeElement === at) still++;
    else {
      at = document.activeElement;
      still = 0;
    }
  }
}
const UNHIDE_CEILING_MS = 20_000;
/**
 * Whether a control holds still for two frames in a row within `REST_MS`, moving under 1 px a frame: one still carried
 * by what holds it (a sheet sliding up after the sweep opened it again) has not come to rest, and a press now would land
 * where it was. The last pixels of an easing's tail, and a change of its size, leave its middle under the pointer. One
 * that moves itself (`slides`) rests only two frames after its own motion ends, not once its easing's tail holds still:
 * in the last frame of a transform transition WebKit hit-tests the box where it was early in the transition, so a press
 * there misses a fanned toast whose box still holds the point and goes to the page under it (#6267). One still sliding
 * when `REST_MS` runs out rests if it holds still then.
 */
async function rests(element: Element): Promise<boolean> {
  const start = performance.now();
  let last = element.getBoundingClientRect();
  let still = 0;
  let ended = 0;
  while (performance.now() - start < REST_MS) {
    await frame();
    if (!element.isConnected) return true;
    ended = slides(element) ? 0 : ended + 1;
    if (element.closest("[data-ouro-moving]")) {
      still = 0;
      last = element.getBoundingClientRect();
      continue;
    }
    const now = element.getBoundingClientRect();
    const moved = Math.hypot(now.x + now.width / 2 - (last.x + last.width / 2), now.y + now.height / 2 - (last.y + last.height / 2));
    still = moved < 1 ? still + 1 : 0;
    if (still >= 2 && ended >= 2) return true;
    last = now;
  }
  return still >= 2;
}

/** Animated properties that change no box's size or place: colours, opacity, paint, and a scale or turn in place. */
const paintOnly = /^(opacity|color|fill|stroke|strokeDashoffset|boxShadow|textShadow|filter|backdropFilter|visibility|clipPath|scale|rotate|--.*|.*Color)$/;

/**
 * Scrolls a control into view for the sweep's next step. A scroll that moved it cuts every settle under way short, as a new
 * press does: the sweep moved the page, and what a settle showed until then is not a whole settle.
 */
function bringIntoView(element: Element): void {
  const before = element.getBoundingClientRect();
  element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  const after = element.getBoundingClientRect();
  if (after.left !== before.left || after.top !== before.top) window.ouroFeel?.cutMotion();
}

/**
 * Whether a running animation outside a control can carry it somewhere else: one that changes a box's size or place (a
 * row growing in above it), or that moves what holds it (a sheet sliding up). The control's own press feedback, a colour
 * and what fades or turns beside it carry nothing.
 */
function carried(element: Element): boolean {
  if (element.closest("[data-ouro-moving]")) return true;
  return document.getAnimations().some((animation) => {
    const effect = animation.effect as KeyframeEffect | null;
    const target = effect?.target;
    if (animation.playState !== "running" || !effect || !target || element.contains(target) || effect.getComputedTiming().iterations === Infinity) return false;
    const properties = effect.getKeyframes().flatMap((keyframe) => Object.keys(keyframe)).filter((key) => !["offset", "computedOffset", "easing", "composite"].includes(key));
    return properties.some((property) => (property === "transform" || property === "translate" ? target.contains(element) : !paintOnly.test(property)));
  });
}

/** Animated properties that move a box: a transform, a translate, or where it is placed. */
const boxMoving = /^(transform|translate|top|right|bottom|left|inset|insetBlock|insetBlockStart|insetBlockEnd|insetInline|insetInlineStart|insetInlineEnd)$/;

/**
 * Whether a control moves itself: one of its own running animations changes its transform, translate or place, as a
 * toast does while its stack fans out or folds (#6267). What `carried` leaves out as the control's own, a colour or an
 * opacity, moves nothing.
 */
function slides(element: Element): boolean {
  return element.getAnimations().some((animation) => {
    const effect = animation.effect as KeyframeEffect | null;
    if (animation.playState !== "running" || !effect || effect.getComputedTiming().iterations === Infinity) return false;
    return effect.getKeyframes().some((keyframe) => Object.keys(keyframe).some((property) => boxMoving.test(property)));
  });
}

/** Why a pointer cannot reach a control: what covers its middle, or where its box lies. */
function blocked(element: Control): string {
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
  return `present but ${rect.width <= 0 || rect.height <= 0 ? "without a box" : style.display === "none" || style.visibility === "hidden" ? "hidden" : element.closest("[inert], [aria-hidden=true]") ? "inert or aria-hidden" : !element.checkVisibility() ? "not drawn, in a panel hidden until found" : "disabled"}`;
}

/** The axis a drag moves along: a separator moves across its own line, a slider along it. */
function axisOf(element: Element): "x" | "y" {
  const vertical = element.getAttribute("aria-orientation") === "vertical";
  return element.getAttribute("role") === "separator" ? (vertical ? "x" : "y") : vertical ? "y" : "x";
}

/** The elements that take focus on their own, without a tabindex. */
const nativelyFocusable = "button:not(:disabled), input:not(:disabled):not([type=hidden]), select:not(:disabled), textarea:not(:disabled), a[href], area[href], summary, iframe, [contenteditable=true]";

// Each instance of a component that holds a catalogue, numbered as the sweep first meets it, so it is the same instance
// after something drawn before it (a status line above a list) moves it to another place.
const instances = new WeakMap<Element, number>();
let instanceCount = 0;

/**
 * The catalogue a control belongs to: controls that are one Ouro part, in one shape, inside one instance of the
 * component that holds them (a picker's emoji, a month's days), named by the instance's place; and its kind, the same
 * part and shape in the same instance wherever it moved. A control that is a component's own root (a Button) is an
 * instance of its own, and belongs to none.
 */
function catalogue(element: Control): { catalogue: string; kind: string } | undefined {
  const control = element.getAttribute("data-ouro-control");
  const part = element.getAttribute("data-ouro-part");
  // A part another component draws (a reaction drawn as a Badge) is its part all the same; a component's own root is not.
  if (!control || !part || element.getAttribute("data-ouro") === control) return undefined;
  const root = element.parentElement?.closest("[data-ouro]");
  if (!root) return undefined;
  const shape: string[] = [];
  for (let node: Element | null = element; node && node !== root; node = node.parentElement) {
    const ouro = node.getAttribute("data-ouro-control");
    const own = node.getAttribute("data-ouro-part");
    shape.unshift(`${node.tagName.toLowerCase()}${ouro ? `[${ouro}${own ? `:${own}` : ""}]` : ""}`);
  }
  if (!instances.has(root)) instances.set(root, ++instanceCount);
  return { catalogue: `${place(root)}|${shape.join(">")}`, kind: `${instances.get(root)}|${shape.join(">")}` };
}

// Each popup in the body, numbered as the sweep first meets it, so a popup that opens anew is told from the one before.
const popups = new WeakMap<Element, number>();
let popupCount = 0;
function popupOf(element: Element): number | undefined {
  let node: Element | null = element;
  while (node && node.parentElement !== document.body) node = node.parentElement;
  if (!node || node.contains(host)) return undefined;
  if (!popups.has(node)) popups.set(node, ++popupCount);
  return popups.get(node);
}

/** What a tooltip says, and the control it is of when that can be told: its name, what it says, whether it is held off, and whether a fresh page gave it that name. */
function tipOf(tip: Element) {
  const owner = portalOwner(tip);
  const says = hashOf(`${triggerLook(tip)}\0${tip.textContent ?? ""}`);
  const words = (tip.textContent ?? "").trim();
  if (!owner?.hasAttribute("data-base-ui-tooltip-trigger")) return { says, words };
  const name = describe(owner);
  return { says, words, trigger: { name, look: triggerLook(owner), off: heldOff(owner), own: atFirst.get(name)?.element.deref() === owner } };
}

// Each control, numbered as the sweep first meets it, so one that only changed what it says is told from one put in its place.
const nodes = new WeakMap<Element, number>();
let nodeCount = 0;
function nodeOf(element: Element): number {
  if (!nodes.has(element)) nodes.set(element, ++nodeCount);
  return nodes.get(element)!;
}

function targetInfo(element: Control) {
  const role = element.getAttribute("role") ?? "";
  const input = element instanceof HTMLInputElement ? element.type : "";
  const typing = element instanceof HTMLTextAreaElement || (element instanceof HTMLElement && element.isContentEditable) ||
    (element instanceof HTMLInputElement && ["text", "search", "email", "url", "tel", "password", "number"].includes(input));
  const arrows = ["slider", "spinbutton", "combobox", "option", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "radio", "separator", "treeitem", "scrollbar"].includes(role) ||
    element instanceof HTMLSelectElement || ["range", "number", "radio"].includes(input);
  // A separator that takes focus is a splitter or a resize edge a pointer can drag (WAI-ARIA's window splitter).
  const gesture = element.matches('input[type=range]') ? "range" : element.matches('[data-ouro-control="resizable"][data-ouro-part="handle"], [data-feel-drag], [role=slider], [role=separator][tabindex]:not([tabindex="-1"])') ? "drag" : undefined;
  // What opens a menu, by positive evidence: it says so (`aria-haspopup` "menu" or "true"), or it is a menu's own trigger,
  // bar trigger or submenu trigger. A menu's items, checkbox and radio items, and close and back controls act or leave
  // instead. A navigation menu's link opens nothing; it keeps the repeated presses it always had, as the one exception.
  const ouroControl = element.getAttribute("data-ouro-control") ?? "";
  const ouroPart = element.getAttribute("data-ouro-part") ?? "";
  const menu = ["menu", "true"].includes(element.getAttribute("aria-haspopup") ?? "") ||
    (/menu/.test(ouroControl) && ["trigger", "bar-trigger", "submenu-trigger"].includes(ouroPart)) ||
    (ouroControl === "navigation-menu" && ouroPart === "link");
  const haspopup = ["menu", "listbox", "tree", "grid", "true"].includes(element.getAttribute("aria-haspopup") ?? "");
  const tooltip = element.hasAttribute("data-base-ui-tooltip-trigger");
  // Ouro's tooltip content wrapper, by its own markup: Base UI makes it focusable only to manage focus, and it has no
  // semantics of its own, so a pointer reaches it but no key does (its trigger's keys open it). One marked as a control of
  // its own (an Ouro control, a drag handle, a tooltip's trigger) keeps its keys.
  const tooltipContent = element.matches('div[data-ouro="tooltip"][data-slot="tooltip-content"][tabindex="-1"]:not([role], [aria-haspopup], [contenteditable], [data-ouro-control], [data-feel-drag], [data-base-ui-tooltip-trigger])');
  // A popup in the body that holds no control of an Ouro component (a tooltip), whatever its name.
  let top: Element | null = element;
  while (top && top.parentElement !== document.body) top = top.parentElement;
  const plain = !!top && !top.contains(host) && !top.querySelector("[data-ouro-control]");
  const name = describe(element);
  const now = place(element);
  const popup = popupOf(element);
  const command = role.startsWith("menuitem");
  const alike = catalogue(element);
  return { target: name, look: triggerLook(element), node: nodeOf(element), typing, arrows, gesture, menu, haspopup, ...(tooltip ? { tooltip } : {}), ...(tooltipContent ? { tooltipContent, tipOf: tipOf(element) } : {}), ...(command ? { command } : {}), ...(plain ? { plain } : {}), native: element.matches(nativelyFocusable), tabIndex: element.tabIndex, catalogue: alike?.catalogue, ...(alike ? { kind: alike.kind } : {}), ...(popup === undefined ? {} : { popup }), ...(now !== name && !name.startsWith(`${now}~`) ? { moved: now } : {}) };
}

declare global {
  interface Window {
    /** The layout animations each component keeps, from scripts/layout-animation-allowed.json (feel/layout-allowed.mts). */
    ouroFeelLayoutAllowed?: Record<string, string[]>;
  }
}

/**
 * The story's own open popup (a menu, a listbox, a dialog or a positioned popup) that covers an element's middle and does
 * not hold it, so a person would close it, with Escape, to reach the element; null when none does. The popup covers it
 * itself, or through its own backdrop: Base UI's, drawn just before the popup's positioner in the same portal. Any other
 * layer is no popup's, whatever else is open.
 */
function storyPopupOver(element: Element): Element | null {
  const rect = element.getBoundingClientRect();
  const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
  if (!hit || element.contains(hit)) return null;
  const backdropOf = (backdrop: Element) => {
    for (let next = backdrop.nextElementSibling; next; next = next.nextElementSibling) {
      const popup = next.matches(openPopup) ? next : next.querySelector(openPopup);
      if (popup) return popup;
    }
    return null;
  };
  const layer = hit.closest(openPopup) ?? (hit.matches('[role="presentation"][data-base-ui-inert]') ? backdropOf(hit) : null);
  // Changes not yet delivered to the observer count too: a close and reopen a moment ago already made it not the story's.
  if (storyWatch) forgetChanged(storyWatch.takeRecords());
  return layer && !layer.contains(element) && storyPopups.has(layer) ? layer : null;
}

/** A short hash of a string, to tell one control from another under the same name. */
function hashOf(text: string): string {
  let hash = 0x811c9dc5;
  for (const char of text) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  return (hash >>> 0).toString(36);
}
/** What holds words of its own. */
const wordedControl = `button, a, input, select, textarea, summary, ${["button", "link", "option", "menuitem", "menuitemcheckbox", "menuitemradio", "tab", "checkbox", "radio", "switch", "slider", "spinbutton", "gridcell", "treeitem", "combobox"].map((role) => `[role=${role}]`).join(", ")}`;
/** What an icon's look leaves out: ids, inline styles, which motion writes, and the dashes a line is drawn in with. */
const notDrawn = new Set(["id", "style", "stroke-dasharray", "stroke-dashoffset"]);
/**
 * How a control without words is drawn: its icon's shapes and pictures and their attributes, but for those above. An id
 * made on each page (`useId`) is read as its place in the icon where a shape refers to it, and an object URL as any other.
 * So two icons that differ only in their dashes, inline styles or object URLs look the same here, and one with any other
 * attribute that motion writes, or that is new on each page, looks different. A part of a drawing that takes focus itself
 * without a control's role (a chart's line, bars or area) is no icon: its shapes are its data and change as it draws
 * itself in, so they are left out altogether.
 */
const drawing = (element: Element) => {
  if (element instanceof SVGElement && !element.matches(wordedControl)) return "";
  const ids = [...element.querySelectorAll("[id]")].map(({ id }) => id);
  const steady = (value: string) => value.replace(/^blob:.*/, "blob:").replace(/#([^\s"')]+)/g, (whole, id: string) => ids.includes(id) ? `#${ids.indexOf(id)}` : whole);
  return [...element.querySelectorAll("svg, svg *, img")]
    .map((shape) => `${shape.localName} ${[...shape.attributes].filter(({ name }) => !notDrawn.has(name)).map(({ name, value }) => `${name}=${steady(value)}`).join(" ")}`).join(";");
};
/** What holds rows, and is known by its label even while it holds none. */
const rowHolder = `ul, ol, menu, table, ${["listbox", "list", "menu", "menubar", "grid", "table", "tree", "treegrid", "tablist", "radiogroup", "toolbar", "feed", "log"].map((role) => `[role=${role}]`).join(", ")}`;
/** The label a control has besides its text: its own, or the elements that label it. */
const nameOf = (element: Element) => element.getAttribute("aria-label")
  ?? (element.getAttribute("aria-labelledby")?.split(/\s+/).map((id) => document.getElementById(id)) ?? [...((element as HTMLInputElement).labels ?? [])]).map((label) => label?.textContent?.trim() ?? "").join(" ");
/**
 * What a control says, or how an icon without words is drawn, but not whether its attributes say it is open or pressed,
 * so a trigger is known again shut, and a toggle that keeps its words after its press. A list or panel that takes focus is
 * known by its label alone, since the words in it are its rows', and a panel of text without a label by that text.
 */
const triggerLook = (element: Element) => {
  const label = nameOf(element);
  const disabled = element.getAttribute("aria-disabled") ?? "";
  if (!element.matches(wordedControl) && (label || element.matches(rowHolder) || element.querySelector(`${wordedControl}, [tabindex]`))) return hashOf(`\0${label}\0${disabled}`);
  const text = element.textContent?.trim() ?? "";
  return hashOf(`${text || label ? `${text}\0${label}` : `\0\0${drawing(element)}`}\0${disabled}`);
};
/**
 * What each control the sweep's pointer took said then, and while it was the last one located, with the last
 * element taken as it: a name alone may pass to another control. The same element with new words is taken as the same control.
 */
const ownLooks = new Map<string, { said: Set<string>; element?: WeakRef<Element> }>();
let watching: { target: string; stop: () => void } | undefined;
/** The control each name was given to on this render and what it said, before the sweep did anything there. */
const atFirst = new Map<string, { element: WeakRef<Element>; look: string }>();
/** Records what a control says while the sweep acts on it, so new words its own press gave it are known as its own. */
function watchOwn(target: string, element: Element): void {
  watching?.stop();
  const known = ownLooks.get(target);
  if (!known) return;
  const { said } = known;
  known.element = new WeakRef(element);
  said.add(triggerLook(element));
  const observer = new MutationObserver(() => said.add(triggerLook(element)));
  observer.observe(element, { subtree: true, childList: true, characterData: true, attributes: true });
  watching = { target, stop: () => {
    if (observer.takeRecords().length > 0) said.add(triggerLook(element));
    observer.disconnect();
    watching = undefined;
  } };
}
/**
 * The element keyboard focus is on, when it is a tooltip's trigger that is held off with a reason (`aria-disabled`, as Send
 * is with nothing to send, which the sweep does not exercise) and focus shows its tooltip: focus the page draws as keyboard
 * focus (`:focus-visible`), with its own menu or popover shut and the last input not a touch, as Tooltip opens on focus.
 * A trigger the sweep exercises shows its tooltip to the sweep's resting pointer instead.
 */
function tipFocused(): HTMLElement | undefined {
  const element = document.activeElement;
  if (!(element instanceof HTMLElement) || !element.hasAttribute("data-base-ui-tooltip-trigger") || !heldOff(element) || !element.matches(":focus-visible")) return undefined;
  if (ownPopupOpen(element)) return undefined;
  return lastInput() === "touch" ? undefined : element;
}
const openTips = () => [...document.querySelectorAll('div[data-ouro="tooltip"][data-slot="tooltip-content"]')].filter((tip) => operable(tip));
/** The open tooltip of `trigger` while keyboard focus holds it: the one tooltip showing, while the trigger says it is open. */
const liveTip = (trigger: HTMLElement) => {
  const tips = document.activeElement === trigger && trigger.hasAttribute("data-popup-open") ? openTips() : [];
  return tips.length === 1 ? tips[0] : undefined;
};
/**
 * Waits, until one deadline `REST_MS` away and only while focus stays on it, for the tooltip the focused trigger opens and
 * for its arrival to end: a page's first tooltip loads its popup's code before it can show (Tooltip's lazy popup). The
 * tooltip is the trigger's while the trigger says it is open, it is the one tooltip showing, and its name says it is that
 * trigger's; otherwise why not.
 */
async function tipShown(trigger: HTMLElement): Promise<{ tip: Element } | { why: string; seen?: Element; missed: boolean }> {
  const deadline = performance.now() + REST_MS;
  let tip = liveTip(trigger);
  while (!tip && document.activeElement === trigger && performance.now() < deadline) {
    await frame();
    tip = liveTip(trigger);
  }
  const arriving = (element: Element) => element.getAnimations({ subtree: true }).some((animation) => animation.playState === "running");
  while (tip && arriving(tip) && performance.now() < deadline) {
    await frame();
    tip = liveTip(trigger);
  }
  if (tip && liveTip(trigger) === tip && tip.isConnected && !arriving(tip)) {
    return describe(tip).startsWith(`${describe(trigger)}⇢`) ? { tip } : { why: `its tooltip ${describe(tip)} is not named for it`, seen: tip, missed: true };
  }
  // Focus the story moves on as the tooltip comes takes the tooltip with it, as it would a person's; a tooltip that keeps
  // focus and is not settled by the deadline is one the sweep missed.
  if (document.activeElement !== trigger) return { why: "focus left it before its tooltip settled", ...(tip ? { seen: tip } : {}), missed: false };
  return tip ? { why: `its tooltip ${describe(tip)} was still arriving after ${REST_MS / 1000} s`, seen: tip, missed: true } : { why: `its tooltip did not show within ${REST_MS / 1000} s`, missed: true };
}

const calls = {
  info: () => ({ stories: [...stories.keys()] }),
  /**
   * The tooltip a Tab's keyboard focus showed on the held-off trigger it landed on, with that trigger, or why it shows none;
   * nothing when focus landed on no such trigger.
   */
  async focusTip(): Promise<{ trigger: string; look: string; tip?: string; why?: string; seen?: string; missed?: boolean } | undefined> {
    const trigger = tipFocused();
    if (!trigger) return undefined;
    const shown = await tipShown(trigger);
    return { trigger: describe(trigger), look: triggerLook(trigger), ...("tip" in shown ? { tip: describe(shown.tip) } : { why: shown.why, missed: shown.missed, ...(shown.seen ? { seen: describe(shown.seen) } : {}) }) };
  },
  /** Whether `tip` shows now as `trigger`'s, the same one (`look`), with keyboard focus on it. */
  tipStill(trigger: string, look: string, tip: string): boolean {
    const element = tipFocused();
    const shown = element && liveTip(element);
    return !!element && !!shown && describe(element) === trigger && triggerLook(element) === look && describe(shown) === tip;
  },
  async prepare(name: string) {
    watching?.stop();
    ownLooks.clear();
    hoverWaits.start();
    const playError = await mount(name);
    const feel = window.ouroFeel;
    if (!feel) throw new Error("Ouro Feel's probe did not load.");
    feel.watchMotion({ case: name, allowed: window.ouroFeelLayoutAllowed });
    const drew = await drawn();
    return { playError, drew, bootOpen };
  },
  /** Waits for a control a press moved to hold still, then where a press can reach it now (a toast its neighbour's dismissal slides). */
  async restedPoint(target: string): Promise<{ x: number; y: number } | undefined> {
    const element = find(target);
    if (!element) return undefined;
    await rests(element);
    return find(target) ? reachablePoint(find(target)!) : undefined;
  },
  /**
   * Renders the story afresh under the same watch, when what the sweep interacted with took a control away or covered it.
   * For a story whose page drew controls of its own accord after its first paint (`drew`, from `prepare`), it waits for the
   * page to finish drawing them as the first look did, so each control is named where the first look named it, not where
   * the page had drawn it so far.
   */
  async reset(name: string, drew = false) {
    window.ouroFeel?.forgetMotion();
    const playError = await mount(name);
    if (drew) await drawn();
    return playError;
  },
  /**
   * Waits, up to `STILL_MS`, for the controls to be the same for 3 frames: after a press, what it draws a frame at a time
   * (the rows a list draws where a press scrolled it) is all there before the sweep names or looks for a control.
   */
  async still() {
    await drawn(0, STILL_MS);
  },
  /** Waits for the story to rest, holding its intervals first when it declares them. */
  async rest(name: string) {
    if (stories.get(name)?.holdIntervals) holding = true;
    await rest();
  },
  beginFrequent(name: string) {
    const feel = window.ouroFeel;
    if (!feel) throw new Error("Ouro Feel's probe did not load.");
    holding = false;
    hoverWaits.stop();
    feel.watchMotion({ case: name, frequent: true, allowed: window.ouroFeelLayoutAllowed });
  },
  /**
   * The controls a person can operate now, and those in a panel hidden until found, marked `undrawn`: found now, as the
   * page holds them, they are visited in their turn once what opens their panel has shown them.
   */
  targets: () => {
    hoverWaits.looked();
    return [...document.querySelectorAll(selector)].filter((element): element is Control => operable(element) || (undrawn(element) && (element instanceof HTMLElement || element instanceof SVGElement)))
      .map((element) => ({ ...targetInfo(element), ...(operable(element) ? {} : { undrawn: true }) }));
  },
  /** The controls the sweep left, or pressed, before what the page set to happen as it hovered them did. */
  hoversCut: () => hoverWaits.cut(),
  /**
   * Waits as long as a hover may take to show something, on the page's own clock, and as long again at most while something
   * the hover set is still to come, as a slow runner leaves a second timer. Says whether nothing was.
   */
  async hoverRest() {
    await frame();
    await frame();
    await new Promise((done) => setTimeoutNative(done, HOVER_MS));
    await frame();
    await frame();
    for (const until = performance.now() + HOVER_MS; !hoverWaits.settled() && performance.now() < until;) await frame();
    return hoverWaits.settled();
  },
  /**
   * Takes focus off a control that holds it, so what a resting pointer shows on it is the pointer's alone; focus anywhere
   * else (a menu the control is in) stays.
   */
  blurFocus: (target: string) => {
    const element = find(target);
    const active = document.activeElement;
    if (element && active instanceof HTMLElement && element.contains(active)) active.blur();
  },
  /** Waits up to `REST_MS` for a tooltip's trigger to say its tooltip is open (`data-popup-open`), then for it to settle. */
  async tooltipOpen(target: string) {
    const start = performance.now();
    while (!find(target)?.hasAttribute("data-popup-open") && performance.now() - start < REST_MS) await frame();
    await settleRunning();
  },
  /**
   * Where to point at a control now: (x, y) while its box still holds that point, even when something covers it there (a
   * modal's backdrop, which a press goes through as a person's would), or while a press there lands on it as `pressed`
   * judges one. One still moving, carried or by itself, is judged once it rests: a press now could land on what slides over
   * it before the press arrives (a toast fanning out under the one that slides over it, #6267). One whose box moved off the point after the sweep found it at rest, leaving something else there (a
   * lightbox's buttons, which follow the next picture's corner once its carousel settles), is pointed at where it went,
   * once it has come to rest, up to `REST_MS`. One the page carried out of reach (a navbar that hides as a scroll a key
   * started carries the page on down) is scrolled into view again, as `locate` brings a control into view, and pointed at
   * once it rests there; `null` when nothing reaches it even then. One gone from the page keeps (x, y), marked `gone`.
   */
  async aim(target: string, x: number, y: number) {
    let element = find(target);
    if (!element) return { x, y, gone: true };
    if (!carried(element) && !slides(element) && (holds(element, x, y) || lands(element, x, y))) return { x, y };
    await rests(element);
    element = find(target);
    if (!element) return { x, y, gone: true };
    if (holds(element, x, y) || lands(element, x, y)) return { x, y };
    const point = reachablePoint(element);
    if (point) return point;
    bringIntoView(element);
    await frame();
    await rests(element);
    element = find(target);
    return element ? reachablePoint(element) ?? null : { x, y, gone: true };
  },
  /**
   * Where to hover a control that moved off the point a hover was aimed at (a lightbox's buttons, which follow the picture's
   * corner): where it is once it has come to rest, up to `REST_MS`; its middle, marked `via`, when something covers it there,
   * for the pointer to rest on first; or `null` when nothing reaches it. Unlike `aim`, it never scrolls, which would move what
   * the page moves on a scroll (a navbar that hides).
   */
  async repoint(target: string) {
    let element = find(target);
    if (!element) return null;
    await rests(element);
    element = find(target);
    if (!element) return null;
    const point = reachablePoint(element);
    if (point) return point;
    // Covered where it rests (the second toast's close under the front toast, once the pointer has left the stack): the
    // pointer rests on what covers its middle first, as it does to uncover it, and the hover is made where that shows it.
    if (!element.checkVisibility()) return null;
    const rect = element.getBoundingClientRect();
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    return x >= 0 && y >= 0 && x < innerWidth && y < innerHeight ? { x, y, via: true } : null;
  },
  /**
   * Where to move the pointer out of the way before hovering `target`: for a control a hover showed (`hoveredOn`) or inside
   * a non-tooltip trigger's body popup, a reachable point on that trigger outside `target`, so moving off `target` does not
   * leave the hover-held panel and close it; otherwise the page's corner (0, 0).
   */
  hoverAway(target: string, hoveredOn?: string) {
    const element = find(target);
    if (!element) return { x: 0, y: 0 };
    const opener = (hoveredOn ? find(hoveredOn) : undefined) ?? (() => {
      const owner = portalOwner(element);
      return owner && !owner.hasAttribute("data-base-ui-tooltip-trigger") && operable(owner) ? owner : undefined;
    })();
    if (!opener || opener === element || element.contains(opener)) return { x: 0, y: 0 };
    const point = reachablePoint(opener);
    if (!point || holds(element, point.x, point.y) || lands(element, point.x, point.y)) return { x: 0, y: 0 };
    return point;
  },
  /** Waits, up to 1.5 s, for what a press set moving to end, so the page is where it comes to rest. */
  async arrived() {
    await settleRunning();
  },
  /**
   * After a press, waits for the tooltip of a trigger the press put under the resting pointer in place of the control
   * pressed (a composer's Send, off once its message has gone, saying why): up to `delay`, its open delay, and `REST_MS`
   * more, for it to say its tooltip is open, then for that to settle. A trigger the press left in place opens its tooltip
   * only on a fresh hover, which the sweep's rest gives it.
   */
  async restingTip(target: string, x: number, y: number, delay: number): Promise<string | undefined> {
    const trigger = document.elementFromPoint(x, y)?.closest("[data-base-ui-tooltip-trigger]");
    const pressed = find(target);
    if (!trigger || (pressed && (pressed.contains(trigger) || trigger.contains(pressed)))) return undefined;
    if (!trigger.hasAttribute("data-popup-open")) {
      const start = performance.now();
      while (trigger.isConnected && !trigger.hasAttribute("data-popup-open") && performance.now() - start < delay + REST_MS) await frame();
      await settleRunning();
    }
    return trigger.isConnected && trigger.hasAttribute("data-popup-open") && trigger.matches(selector) && operable(trigger) ? describe(trigger) : undefined;
  },
  /** Whether a control is no longer operable in the page (for example, its single press removed it). */
  gone: (target: string) => !find(target),
  /** Whether a modal hides the control a name was given to: still drawn, but inert or hidden from assistive technology. */
  hiddenByModal: (target: string) => !!hiddenByModal(target),
  /** Marks the popups open now, right after a fresh render, as the story's own. */
  markStoryPopups: () => markStoryPopups(),
  /**
   * The open popup the control is not in (a menu, a listbox, a dialog or a positioned popup) that covers the control's
   * middle, named, so a person would close it, with Escape, to reach the control; null when none does. The popup covers it
   * itself, or through its own backdrop: Base UI's, drawn just before the popup's positioner in the same portal. Any other
   * layer is no popup's, whatever else is open.
   */
  coveredByPopup: (target: string): string | null => {
    const element = find(target) ?? holdersOf.get(target)?.deref();
    const layer = element?.isConnected ? storyPopupOver(element) : null;
    return layer ? describe(layer) : null;
  },
  /**
   * Where to hover to show a control again that a hover showed, when its name says which row of a long list it is in
   * (`@<key>`): that row, brought into view; `missing` when no row, or more than one, is that row now, so no other row's
   * hover can stand in for it. Null when the name names no row. A row that draws no box of its own (a MessageList slot, which
   * is `display: contents`) is hovered on what it draws. A row the story's own popup covers names it (`covered`), so the
   * sweep can close it first.
   */
  async rowPoint(target: string): Promise<{ x: number; y: number } | { missing: string; covered?: string } | null> {
    const segment = target.split(/>|⇢/).filter((part) => part.includes("@")).at(-1);
    if (segment === undefined) return null;
    const key = decodeURIComponent(segment.slice(segment.indexOf("@") + 1));
    const keyed = () => [...document.querySelectorAll("[data-ouro-message-list-slot], li[aria-posinset]")].filter((row) => rowIdentity(row) === key);
    const drawnBy = (row: Element) => (getComputedStyle(row).display === "contents" ? [...row.children] : [row])
      .filter((box): box is HTMLElement | SVGElement => box instanceof HTMLElement || box instanceof SVGElement);
    const unique = (rows: Element[]) => rows.length === 1 ? undefined : { missing: rows.length === 0 ? `no row ${key} in the page` : `${rows.length} rows are ${key}` };
    const before = keyed();
    const none = unique(before);
    if (none) return none;
    const first = drawnBy(before[0]!);
    if (first.length === 0) return { missing: `row ${key} draws nothing` };
    bringIntoView(first[0]!);
    // A windowed list can give the row's node to another key, or draw a second row with this key, as it scrolls, and redraws
    // a task or more after the scroll: the row is looked for again once the rows with this key and the first one's box have
    // held for two frames, up to ten.
    const state = () => {
      const rows = keyed();
      const box = rows.length === 1 ? drawnBy(rows[0]!)[0]?.getBoundingClientRect() : undefined;
      return { rows, at: box ? `${Math.round(box.x)},${Math.round(box.y)} ${Math.round(box.width)}x${Math.round(box.height)}` : "" };
    };
    let last = state();
    let held = 0;
    for (let frames = 0; held < 2 && frames < 10; frames++) {
      await frame();
      const now = state();
      held = now.at === last.at && now.rows.length === last.rows.length && now.rows.every((row, index) => row === last.rows[index]) ? held + 1 : 0;
      last = now;
    }
    // A row still moving after ten frames is no place to hover: nothing is.
    if (held < 2) return { missing: `row ${key} was still moving` };
    const after = keyed();
    const gone = unique(after);
    if (gone) return gone;
    const row = after[0]!;
    const boxes = drawnBy(row);
    for (const box of boxes) {
      const point = reachablePoint(box);
      // A point on what holds the row (a list's padding beside it) is not the row.
      const hit = point && document.elementFromPoint(point.x, point.y);
      if (point && hit && row.contains(hit)) return point;
    }
    const cover = boxes[0] && storyPopupOver(boxes[0]);
    return cover ? { missing: `row ${key} is under ${describe(cover)}`, covered: describe(cover) } : { missing: `row ${key} is not reachable by pointer` };
  },
  /** Waits up to `REST_MS` for a control to be in the page under its name (one a hover shows after a moment). */
  async appears(target: string) {
    const start = performance.now();
    while (!find(target) && performance.now() - start < REST_MS) await frame();
  },
  /**
   * Waits for a modal to stop hiding the control a name was given to; whether it did. While the page still has an animation
   * running or a popup playing its exit, the modal's close has not ended, so it waits on that; once nothing moves it
   * allows `REST_MS` after the last of it, and `UNHIDE_CEILING_MS` at most.
   */
  async unhidden(target: string) {
    const start = performance.now();
    let lastMoving = start;
    while (hiddenByModal(target)) {
      const now = performance.now();
      if (document.getAnimations().some((animation) => animation.effect?.getComputedTiming().iterations !== Infinity && animation.playState === "running") || document.querySelector("[data-ending-style]")) lastMoving = now;
      if (now - start >= UNHIDE_CEILING_MS || now - lastMoving >= REST_MS) return false;
      await frame();
    }
    return true;
  },
  arm,
  /** Whether the press since `arm` reached its control, and if not, where it went. */
  received,
  armHover,
  /** Whether the hover since `armHover` reached its control, and if not, where it went. */
  hovered,
  /** Whether the control a name was given to is still in a panel hidden until found, which the page does not draw. */
  undrawn: (target: string) => !find(target) && [...document.querySelectorAll(selector)].some((element) => describe(element) === target && undrawn(element)),
  /** Controls in a popup playing its exit, which the sweep does not operate. */
  closing: () => [...document.querySelectorAll(LEAVING)].flatMap((popup) => [...popup.querySelectorAll(selector)].filter(present).map(describe)),
  /**
   * After a press: with `wait`, waits for a popup the press closed or opened again to finish (Base UI marks a popup opened
   * again with data-ending-style until its next frame); then says whether the control is still there, and whether the pointer at
   * (x, y) is on it or on what covers it (its own popup's backdrop), and whether the press since `arm` reached it. With
   * `rearm`, the next press of a control still there is judged from the moment this returns.
   */
  async pressed(target: string, x: number, y: number, wait: boolean, rearm = false) {
    const start = performance.now();
    const boxBefore = armed?.box;
    const got = received();
    if (wait) await frame();
    while (wait && document.querySelector("[data-ending-style]") && performance.now() - start < 1500) {
      if (!(await settleRunning())) await frame();
    }
    // What the press revealed for a moment counts too: a menu its first press opened and the next closed.
    const now = wait ? [] : controls().map(targetInfo);
    let element = find(target);
    // A control an animation still carries (a row growing in above it pushes it down a little each frame) may be under the
    // pointer now and gone from under it by the next press: it is judged once it has come to rest, up to `REST_MS`.
    if (element && !wait && carried(element)) {
      await rests(element);
      element = find(target);
    }
    const hit = document.elementFromPoint(x, y);
    if (!element) {
      // A control a modal hid from the rest of the page (inert or aria-hidden) is still there, but no one can operate it:
      // what covers it is named, and it is not pressed again.
      const hidden = hiddenByModal(target);
      return { ...got, present: false, under: false, ...(hidden && hit && !hidden.contains(hit) ? { hiddenBy: describe(hit) } : {}), expanded: null, selected: null, targets: now };
    }
    const under = lands(element, x, y);
    // A control the press moved away from the pointer (a list that grew above it), or a container that shifted while
    // still holding the point so a different child now lies there (a combobox popup pushed down by a wrapped chip), is
    // pressed at its shifted spot so each press lands on the same target.
    let away: { x: number; y: number } | undefined;
    if (!under && !holds(element, x, y)) {
      away = reachablePoint(element);
    } else if (under && boxBefore) {
      const nowBox = element.getBoundingClientRect();
      const sameSize = Math.abs(nowBox.width - boxBefore.width) < 2 && Math.abs(nowBox.height - boxBefore.height) < 2;
      const dx = nowBox.x - boxBefore.x, dy = nowBox.y - boxBefore.y;
      if (sameSize && Math.hypot(dx, dy) >= 2) {
        const shifted = { x: x + dx, y: y + dy };
        away = lands(element, shifted.x, shifted.y) ? shifted : reachablePoint(element);
      }
    }
    // The next press is judged from here, so it follows this one as closely as before.
    if (rearm) arm(target, false);
    return { ...got, present: true, under, cover: under || !hit ? undefined : describe(hit), ...(away ? { movedTo: away } : {}), expanded: element.getAttribute("aria-expanded"), haspopup: element.hasAttribute("aria-haspopup"), selected: element.getAttribute("aria-selected"), targets: now };
  },
  /** Rebinds a target name to a freshly rendered control whose sibling index shifted after a reset. */
  alias(from: string, to: string) {
    const element = find(to);
    if (!element) return;
    const known = named.get(element);
    if (known && holdersOf.get(known.name)?.deref() === element) holdersOf.delete(known.name);
    named.set(element, known?.owner ? { name: from, owner: known.owner } : { name: from });
    holdersOf.set(from, new WeakRef(element));
  },
  /** A control's aria-expanded, before a press. */
  expanded: (target: string) => find(target)?.getAttribute("aria-expanded") ?? null,
  /** Whether a control currently holds its own popup open (both `aria-expanded="true"` and an `aria-haspopup` value). */
  popupOpen: (target: string) => {
    const element = find(target);
    return !!element && ownPopupOpen(element);
  },
  /** Elements a person could operate that the sweep cannot (an element of another kind, a popup's closing contents). */
  unoperated: () => [...document.querySelectorAll(selector)].filter((element) => present(element) && !operable(element) && !undrawn(element))
    .map((element) => `${describe(element)}${leaves(element) ? " (in a closing popup)" : " (neither an HTML nor an SVG element)"}`),
  /**
   * Names every control as this render shows it, and keeps which control got each name (`replaced`). One shown disabled
   * gets its name now too, so a Send that something else enables later has the name a fresh page gives it.
   */
  nameAll() {
    atFirst.clear();
    for (const element of document.querySelectorAll(selector)) {
      if (operable(element) || undrawn(element)) atFirst.set(describe(element), { element: new WeakRef(element), look: triggerLook(element) });
      else if (shownDisabled(element)) describe(element);
    }
  },
  /**
   * Whether a name this render gave one control is held by `another` now, or the control this render gave it to said
   * something `unlike` what the one first found said (`look`). Neither when the first one only has new words.
   */
  replaced(target: string, look: string): "another" | "unlike" | null {
    const element = find(target);
    const first = atFirst.get(target);
    if (!element || !first) return null;
    if (first.element.deref() !== element) return "another";
    return first.look === look ? null : "unlike";
  },
  /** Takes the control that holds a name now as the one every later action under that name is for. */
  claim(target: string, look: string) {
    ownLooks.set(target, { said: new Set([look]) });
    const element = find(target);
    if (element && triggerLook(element) === look) watchOwn(target, element);
  },
  async locate(target: string, focus: boolean, rest = !focus, opened = false, look?: string | null, own = false) {
    // What the sweep does to another control from here on is not this one's doing.
    if (watching && watching.target !== target) watching.stop();
    await busyEnded();
    let element = find(target);
    // A popup that is still opening or closing (a menu pressed shut and open again) may not hold it yet: wait for that
    // motion, up to 1.5s, and look again.
    if (!element) {
      await frame();
      await settleRunning();
      element = find(target);
    }
    // A control the sweep's press just opened the way to is focused once the popup it opened has placed its own focus, as a
    // person's key finds it: a filterable menu's list, focused before its search takes focus, keeps it, but hands focus
    // back to the search once it has, so no key reaches the list (#6616). One focused while a popup is still playing its
    // exit is focused once that popup has given focus back, which would take it from the control (#6642).
    if (element && focus && (opened || document.querySelector("[data-ending-style]"))) {
      await focusRests();
      element = find(target);
    }
    if (!element) return { target, absent: absent(target) };
    // Before any focus: a popup that keeps its own state may reopen with another control under this one's name (#6820).
    // A call crosses to the page as JSON, so a look left out arrives as null.
    // Once the sweep has acted on a control, only its own element, or one that says something it has said, is that control.
    const known = own ? ownLooks.get(target) : undefined;
    if (known ? known.element?.deref() !== element && !known.said.has(triggerLook(element)) : typeof look === "string" && triggerLook(element) !== look) return { target, absent: "what holds its name says something other than what the sweep last recorded for it", otherLook: true };
    if (known) watchOwn(target, element);
    bringIntoView(element);
    if (focus) element.focus();
    let before = element.getBoundingClientRect();
    await frame();
    let point = reachablePoint(element);
    for (let attempt = 0; !point && attempt < 3; attempt++) {
      await frame();
      bringIntoView(element);
      before = element.getBoundingClientRect();
      await frame();
      point = reachablePoint(element);
    }
    // A popup the sweep just opened may still be sliding in (a sheet from the bottom): wait for it, up to 1.5s, and look again.
    if (!point && await settleRunning()) {
      await frame();
      bringIntoView(element);
      before = element.getBoundingClientRect();
      await frame();
      point = reachablePoint(element);
    }
    // A control the pointer reaches while what holds it still moves (a sheet sliding up, or a scroll a key started) is
    // pressed where it comes to rest, not where it was a moment before: wait for its box to hold still, and one that never
    // does is not reachable. A catalogue's control, pressed at once rather than waited for, waits too while its popup is
    // still opening (a picker's sheet the sweep opened again), first for the popup to start sliding.
    let moving = false;
    if (point) {
      const after = element.getBoundingClientRect();
      const shifted = Math.hypot(after.x + after.width / 2 - (before.x + before.width / 2), after.y + after.height / 2 - (before.y + before.height / 2)) >= 1;
      if (rest || (!focus && (shifted || carried(element) || !!element.closest("[data-starting-style]")))) {
        const start = performance.now();
        while (!rest && element.closest("[data-starting-style]") && performance.now() - start < REST_MS) await frame();
        moving = !(await rests(element));
        point = moving ? undefined : reachablePoint(element);
        // One that what holds it carried out of view while it came to rest (a row whose list took back the scroll that
        // showed it, as a MessageList holds its reader's place) is brought into view again, as a person scrolls back to
        // it, and judged once it rests there.
        for (let again = 0; !moving && !point && outOfView(element) && again < 2; again++) {
          bringIntoView(element);
          await frame();
          moving = !(await rests(element));
          point = moving ? undefined : reachablePoint(element);
        }
      }
    }
    // A control that measures visually hidden is judged again once its box has settled: one in a dialog still opening, or
    // one whose popup closed meanwhile, is no skip link.
    let concealed = false;
    if (!point && !moving && (visuallyHidden(element) || !!element.closest("[data-starting-style], [data-ending-style]"))) {
      await settledBox(element);
      concealed = visuallyHidden(element);
      if (!concealed && element.isConnected) {
        bringIntoView(element);
        await frame();
        point = reachablePoint(element);
      }
    }
    const rect = element.getBoundingClientRect();
    return { ...targetInfo(element), x: point?.x ?? rect.x + rect.width / 2, y: point?.y ?? rect.y + rect.height / 2,
      reachable: !!point,
      concealed,
      ...(point ? {} : { blocked: moving ? `its box was still moving ${REST_MS / 1000} s after the sweep found it` : blocked(element) }),
      focused: document.activeElement === element,
      // Where focus went instead, when the control handed it on (an OTP field to its first empty slot).
      ...(focus && document.activeElement !== element && document.activeElement && document.activeElement !== document.body ? { focusedOn: describe(document.activeElement) } : {}),
      axis: axisOf(element) };
  },
  beginGesture(name: string, target: string) {
    const element = find(target);
    if (!element) return false;
    holding = false;
    for (const old of document.querySelectorAll("[data-feel-motion-target]")) old.removeAttribute("data-feel-motion-target");
    element.setAttribute("data-feel-motion-target", "");
    const feel = window.ouroFeel;
    if (!feel) throw new Error("Ouro Feel's probe did not load.");
    feel.watchMotion({ case: name, gesture: "[data-feel-motion-target]", axis: axisOf(element), allowed: window.ouroFeelLayoutAllowed });
    return true;
  },
  async finish(): Promise<RunResult & { stillMoving: string[] }> {
    const feel = window.ouroFeel;
    if (!feel) throw new Error("Ouro Feel's probe did not load.");
    await frame();
    await frame();
    // A picture that has just changed is judged once it has stood; what never stands still is left to the watch's own bound.
    for (const start = performance.now(); feel.judgingMotion() && performance.now() - start < 2000;) await frame();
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
