"use client";

import { useCallback, type RefCallback } from "react";
import { lastPress } from "@/registry/ouro/lib/ouro/last-input";

/**
 * What can take focus: links, enabled form controls and anything in the tab order. A control
 * that only says it is disabled (`aria-disabled`) still can.
 */
export const tabbable = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Whether an element can take focus now: laid out, and not inert or hidden from assistive tech. */
export function reachable(element: HTMLElement): boolean {
  return element.getClientRects().length > 0 && element.closest('[inert], [aria-hidden="true"]') === null;
}

/**
 * Input types that bring up no on-screen keyboard.
 *
 * @claim "Input types that bring up no" registry/ouro/lib/ouro/focus-handoff.test.tsx verify:testExists(registry/ouro/lib/ouro/focus-handoff.test.tsx::handOffFocus > lands on a control that brings up no keyboard after a tap: %s)
 */
const keyless = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);

/** Whether an element takes typing, so focusing it brings up a phone's keyboard: a text field, a text area or an editable region. */
export function takesTyping(element: Element | null): boolean {
  if (element instanceof HTMLTextAreaElement) return !element.readOnly;
  if (element instanceof HTMLInputElement) return !element.readOnly && !keyless.has(element.type);
  return element instanceof HTMLElement && element.isContentEditable;
}

/** Whether `candidate` comes after `marker` in the page, and is not inside it. */
function follows(marker: Element, candidate: Element): boolean {
  return (marker.compareDocumentPosition(candidate) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 && !marker.contains(candidate);
}

/**
 * Where a handoff may look: no higher than `within`, and, when nothing there can take focus, `fallback`.
 *
 * @claim "Where a handoff may look" registry/ouro/lib/ouro/focus-handoff.test.tsx verify:testExists(registry/ouro/lib/ouro/focus-handoff.test.tsx::handOffFocus > climbs no higher than `within`, then focuses `fallback`, or leaves focus on the page)
 */
export interface FocusHandoffOptions {
  /**
   * The highest element the search climbs to (a toast region): focus never leaves it for a
   * control elsewhere in the page.
   *
   * @claim "The highest element the search climbs to" registry/ouro/lib/ouro/focus-handoff.test.tsx verify:testExists(registry/ouro/lib/ouro/focus-handoff.test.tsx::handOffFocus > climbs no higher than `within`, then focuses `fallback`, or leaves focus on the page)
   */
  within?: Element | null;
  /** Where focus goes when nothing within can take it (where it came from), if still in the page and reachable. */
  fallback?: HTMLElement | null;
}

/**
 * Keeps focus in the page when `root`, which holds it, is about to leave it: call it just before
 * the element goes (`useFocusHandoff` does). Once the page has updated, if focus fell to `<body>`,
 * it moves to what now stands where the element stood: the first control after it in the same
 * parent (the next attachment's remove button, the button that replaced an alert), else the last
 * one before it, else the same one level up, and so on, no higher than `within`, then to
 * `fallback`. It does nothing when focus is elsewhere, when something else has already taken it,
 * or when the element's parent left too: when a whole region goes (a route change), the app
 * decides where focus lands. A list item that held only the element (a list's row in its `<li>`)
 * may go with it: the search then starts where the item stood. When its neighbours leave too, the
 * search starts after the nearest one still there. After a tap it passes over text fields, `fallback`
 * included, which would bring up the phone's keyboard, unless the person was typing in the element that goes.
 *
 * Internal: Ouro UI components use it; apps don't need to.
 *
 * @claim "it moves to what now stands where the element stood" registry/ouro/lib/ouro/focus-handoff.test.tsx verify:testExists(registry/ouro/lib/ouro/focus-handoff.test.tsx::handOffFocus > moves focus to the next control where the element stood) verify:testExists(registry/ouro/lib/ouro/focus-handoff.test.tsx::handOffFocus > moves focus to the last control before it when nothing follows) verify:testExists(registry/ouro/lib/ouro/focus-handoff.test.tsx::handOffFocus > looks one level up when the parent holds no other control, after the part that held the element)
 * @claim "it moves to what now stands where the element stood" registry/ouro/lib/ouro/focus-handoff.test.tsx verify:testExists(registry/ouro/lib/ouro/focus-handoff.test.tsx::handOffFocus > climbs no higher than `within`, then focuses `fallback`, or leaves focus on the page)
 * @claim "the search starts after the nearest one still there" registry/ouro/lib/ouro/focus-handoff.test.tsx verify:testExists(registry/ouro/lib/ouro/focus-handoff.test.tsx::handOffFocus > starts after the nearest neighbour still there when the ones before the element leave with it)
 * @claim "After a tap it passes over text fields" registry/ouro/lib/ouro/focus-handoff.test.tsx verify:testExists(registry/ouro/lib/ouro/focus-handoff.test.tsx::handOffFocus > passes over a text field after a tap by %s, and takes it after a mouse press or a key) verify:testExists(registry/ouro/lib/ouro/focus-handoff.test.tsx::handOffFocus > leaves a text field that is the `fallback` alone after a tap, and takes it after a key) verify:testExists(registry/ouro/lib/ouro/focus-handoff.test.tsx::handOffFocus > moves from one text field to the next after a tap, since the keyboard is already up)
 */
export function handOffFocus(root: Element, { within, fallback }: FocusHandoffOptions = {}): void {
  const document = root.ownerDocument;
  if (!root.contains(document.activeElement)) return;
  const own = root.parentElement;
  // The page's own root element has nothing around it to look in.
  if (own === null) return;
  // Where the element stood, and where the list item that held only it stood (a list's row goes with its <li>): the
  // search starts at the innermost of them still in the page.
  const places = [{ parent: own, before: siblingsBefore(root) }];
  if (own.matches('li, [role="listitem"]') && own.childElementCount === 1) places.push({ parent: own.parentElement!, before: siblingsBefore(own) });
  const top = within?.parentElement ?? null;
  // A finger or a pen types on the on-screen keyboard. A text field that had focus already has it up.
  const tapped = lastPress() === "touch" || lastPress() === "pen";
  const quiet = tapped && !takesTyping(document.activeElement);
  const takes = (candidate: HTMLElement) => reachable(candidate) && !(quiet && takesTyping(candidate));
  queueMicrotask(() => {
    const active = document.activeElement;
    if (active !== null && active !== document.body && active.isConnected) return;
    const place = places.find((candidate) => candidate.parent.isConnected);
    if (place === undefined) return;
    const { parent, before } = place;
    let child: Element | null = null;
    for (let scope: Element | null = parent; scope !== null && scope !== top; child = scope, scope = scope.parentElement) {
      const candidates = [...scope.querySelectorAll<HTMLElement>(tabbable)].filter(takes);
      if (candidates.length === 0) continue;
      // In the parent, after the nearest sibling before the element that is still there (from the
      // start when none is); higher up, after the child that held it.
      const marker = child ?? before.find((sibling) => sibling.parentElement === parent) ?? null;
      const target = candidates.find((candidate) => marker === null || follows(marker, candidate)) ?? candidates.at(-1)!;
      target.focus();
      return;
    }
    if (fallback?.isConnected && takes(fallback)) fallback.focus();
  });
}

/** The siblings before `element`, nearest first, read while it still has them. */
function siblingsBefore(element: Element): Element[] {
  const before: Element[] = [];
  for (let sibling = element.previousElementSibling; sibling !== null; sibling = sibling.previousElementSibling) before.push(sibling);
  return before;
}

/**
 * A ref that hands focus on (`handOffFocus`) when its element leaves the page while it holds
 * focus: for a component a press removes, as an alert's dismiss button or an attachment's remove
 * button does.
 *
 * Internal: Ouro UI components use it; apps don't need to.
 *
 * `options`, read as the element goes, bounds the search (`within`) and names where focus goes when
 * nothing there can take it (`fallback`); define it outside the component, so the ref stays the same.
 *
 * @example
 * const handoff = useFocusHandoff<HTMLDivElement>();
 * const ref = useMergedRef(props.ref, handoff);
 */
export function useFocusHandoff<T extends Element>(options?: (element: T) => FocusHandoffOptions): RefCallback<T> {
  return useCallback((element: T | null) => (element === null ? undefined : () => handOffFocus(element, options?.(element))), [options]);
}
