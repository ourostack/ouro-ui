"use client";

import { Component, createRef, useCallback, useEffect, useId, useInsertionEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ComponentType, type FocusEvent, type JSX, type MouseEvent, type ReactNode } from "react";
import { Alert } from "@/registry/ouro/components/ouro/alert/alert";
import { AspectRatio } from "@/registry/ouro/components/ouro/aspect-ratio/aspect-ratio";
import { Badge } from "@/registry/ouro/components/ouro/badge/badge";
import { Button, type ButtonProps } from "@/registry/ouro/components/ouro/button/button";
import { Card } from "@/registry/ouro/components/ouro/card/card";
import { DescriptionList } from "@/registry/ouro/components/ouro/description-list/description-list";
import { OtpField } from "@/registry/ouro/components/ouro/otp-field/otp-field";
import { Item, type ItemProps } from "@/registry/ouro/components/ouro/item/item";
import { ScreenPage, type PageFade } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen-parts";
import { ReactionRing } from "@/registry/ouro/components/ouro/reaction-ring/reaction-ring";
import { Reaction } from "@/registry/ouro/components/ouro/reaction-ring/reaction";
import { Separator } from "@/registry/ouro/components/ouro/separator/separator";
import { Row } from "@/registry/ouro/components/ouro/stack/row";
import { Stack, type LayoutGap } from "@/registry/ouro/components/ouro/stack/stack";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";
import { Text } from "@/registry/ouro/components/ouro/text/text";
import { TextField, type TextFieldProps } from "@/registry/ouro/components/ouro/text-field/text-field";
import { screenEventProblems, screenPages, screenTreeProblems, type ComposedNode, type ScreenCatalog, type ScreenEventMessage, type TreeProblem } from "@/registry/ouro/lib/ouro/a2ui-core";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { handOffFocus } from "@/registry/ouro/lib/ouro/focus-handoff";
import { pressOrigin } from "@/registry/ouro/lib/ouro/press-origin";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { focusStart, keepPages, keepPlace, pageParts, readPages, readPlace } from "@/registry/ouro/lib/ouro/screen-place";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";

/** Props passed to an app's screen component. */
export interface OuroScreenPartProps {
  /** The validated, unmodified node. Its `id` is what the part is kept by: while the id is in the tree, the part stays mounted, wherever the tree puts it. */
  node: ComposedNode;
  /**
   * Its already drawn children. Render them once.
   *
   * An `App.` part among them is drawn beside this part, not inside it, so it can move without losing its state:
   * it does not read React context this part provides, reach this part's React event handlers, or show an error or
   * suspend in this part's boundaries (the ones around the screen catch it), and it stays mounted while this part
   * leaves `children` out. Pass what it needs in the tree, or listen with `addEventListener`.
   * Wrapper elements with `display: contents` surround it, so a list of parts takes `role="list"` and `role="listitem"`, not `ul` and `li`.
   * Moving a part takes its element out of the page and puts it back, so a frame in it loads again, a video pauses, a modal
   * `<dialog>` closes and half-composed text ends.
   * A part that reorders its children keeps their scroll offsets too, except one it sets back to the start in a layout effect as it does.
   * In a page the server drew, what a person typed, chose and focused in a part's fields before it started is kept, by each field's
   * label, name and type, through the part's own handlers; not in fields nothing tells apart when their number differs, and not an
   * attached file, an opened `<details>` or focus on its summary, editable text, selected text or scroll offsets.
   */
  children: ReactNode;
  /** Send this node's declared event; core checks it before the app hears it, and refuses it once the node has left the tree. */
  emit: (event: string, value?: ScreenEventMessage["value"], origin?: ScreenEventMessage["origin"]) => void;
}

/** Props for {@link OuroScreen}. */
export interface OuroScreenProps {
  /** The screen catalog created by core's `screenCatalog`. */
  catalog: ScreenCatalog;
  /** The app's unmodified screen tree. */
  tree: ComposedNode;
  /**
   * A React component for each `App.` part used by the tree.
   * @claim "A React component for each `App.` part used by the tree." registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > keeps the last good tree and reports an invalid or incompletely rendered tree)
   * @claim "A React component for each `App.` part used by the tree." registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > draws an app part with children and checks its events)
   */
  components?: Readonly<Record<string, ComponentType<OuroScreenPartProps>>> | undefined;
  /**
   * Handles each accepted event, in order. Publish and return the newest raw tree, even when unchanged.
   * The next event waits for the answer. The answer is drawn at once, and the next event is checked against it, until the app publishes another tree.
   * A tree published before counts as the answer only when it is the one published now, and so does a copy of the tree the handler started from once another was published.
   * Build the answer from the app's newest state after waiting: another older tree cannot be told from a new one.
   * A press that only an earlier tree accepts is refused unless that tree is back by its turn, so publish it at once, not in a slow transition.
   * A press on something `exact` is refused if it changed, or was busy, disabled, covered or gone, while the press waited its turn.
   * An answer with problems, a rejected promise and a published tree with problems leave the last good tree in use, and the events after them still arrive.
   * @claim "Handles each accepted event, in order." registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > waits for an answer before checking the next event)
   * @claim "Publish and return the newest raw tree, even when unchanged." registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > checks a second press against the async answer without waiting for React to commit)
   * @claim "The answer is drawn at once, and the next event is checked against it, until the app publishes another tree." registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > draws the answer until the app publishes another tree, and checks the next press against it)
   * @claim "A tree published before counts as the answer only when it is the one published now, and so does a copy of the tree the handler started from once another was published." registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > keeps the tree published while the handler ran when the handler returns the one it started from) verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > goes back to a screen the app published before when the handler publishes and returns it) verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > keeps the newer published tree when the handler answers with a copy of the one it started from)
   * @claim "A press that only an earlier tree accepts is refused unless that tree is back by its turn" registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > drops a press only an earlier tree accepts while the app publishes it in a slow transition: %s) verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > never sends a refused press later, when the app comes back to the screen it was made on)
   * @claim "A press on something `exact` is refused if it changed, or was busy, disabled, covered or gone, while the press waited its turn." registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > refuses a queued press when what is exact, %s, and came back before its turn)
   * @claim "An answer with problems, a rejected promise and a published tree with problems leave the last good tree in use, and the events after them still arrive." registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > sends the presses after an answer with problems and after a rejected one) verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > still presses the screen it shows while the published tree has problems)
   */
  onEvent: (event: ScreenEventMessage) => ComposedNode | Promise<ComposedNode>;
  /** Receives the problems of a published tree or an answer that is not drawn. The last good screen stays, and still works. */
  onProblems: (problems: TreeProblem[]) => void;
  /** Receives an error thrown or rejected by `onEvent`, also after the screen has gone. Without it, the error goes to the page's `error` event. */
  onError?: ((error: unknown) => void | Promise<void>) | undefined;
  /** Layout classes only. */
  className?: string | undefined;
}

const gaps: Record<string, LayoutGap> = { none: "none", small: "sm", medium: "md", large: "lg" };
const tones: Record<string, "primary" | "success" | "warning" | "destructive"> = { info: "primary", success: "success", warning: "warning", danger: "destructive" };
/** In a column, buttons and badges keep their own width and the rest fills it, as core's Stack says. */
const columnClass = "[:where(&>[data-slot=badge],&>[data-slot=button])]:w-fit";
/** In a centred group, what fills a column still does, and its own words, its buttons and badges and an app's parts are in the middle. */
const centeredClass = "[&>:not([data-slot=badge],[data-slot=button],[data-slot=ouro-screen-heading],[data-slot=ouro-screen-text])]:self-stretch";
/** Core's limit for words, until text is past one and a half times its usual size and needs the window's width. */
const centeredWordsClass = "max-w-[min(100%,max(560px,(1rem-24px)*9999))]";
const aspects: Record<string, number> = { landscape: 4 / 3, square: 1, portrait: 3 / 4, wide: 16 / 9 };
const noParts: Readonly<Record<string, ComponentType<OuroScreenPartProps>>> = {};
const builtins = new Set(["Card", "Stack", "Heading", "Text", "Image", "Badge", "List", "DescriptionList", "Separator", "Alert", "Screen.Button", "Screen.TextField", "Screen.OtpField", "Screen.Item", "Screen.Page", "Screen.Centered", "Screen.ReactionRing", "Screen.Reaction"]);

interface Drawing {
  source: ComposedNode;
  catalogSource: ScreenCatalog;
  parts: NonNullable<OuroScreenProps["components"]>;
  tree: ComposedNode;
  catalog: ScreenCatalog;
}

interface Offset { left: number; top: number; restored?: { left: number; top: number } }

/** An app's part: its own element, and the scroll offsets to put back once it has moved. */
interface Kept {
  host: HTMLElement;
  scrolls: Map<Element, Offset>;
  /** Forgets a kept offset once the person or the app scrolls that element. */
  scrolled: (event: Event) => void;
}

function keep(host: HTMLElement): Kept {
  const scrolls: Kept["scrolls"] = new Map();
  const scrolled = ({ currentTarget }: Event) => {
    const element = currentTarget as Element;
    // The event of a scroll from just before it was hidden can come after.
    if (!isDrawn(element)) return;
    scrolls.delete(element);
  };
  return { host, scrolls, scrolled };
}

type Selected = [Node | null, number, Node | null, number];

/**
 * What a part's own drawing needs to move its children: reads before its DOM moves, and offsets noted before it hides a list.
 */
interface OwnMoves {
  offsets: WeakMap<Element, Offset>;
  selection: Selected | null;
  observer: MutationObserver | null;
  parents: Map<Element, () => void>;
}

/** What one screen keeps by node id. `kept` and `own` last; the others last for one commit: `around` is the scrollers the screen is in, with whether a missing part cut them short, and `saved` the elements read so far. */
interface Parts {
  kept: Map<string, Kept>;
  around: Map<Element, Offset & { cut?: boolean }>;
  saved: Set<Element>;
  own: OwnMoves;
  focus: HTMLElement | null;
  selection: Selected | null;
  button: string | null;
  caret: [number | null, number | null] | null;
  /** Which of a code's boxes had focus. */
  box: number;
  typing: Map<string, Typing>;
}

/** What a person typed in one field, kept while the tree has that field, wherever the tree puts it. */
interface Typing {
  id: string;
  /** An id may move on to another kind of part, which isn't this field. */
  component: string;
  text: string;
  /** Goes up as the person types, from the one the first tree gave. */
  edit: number;
  /** The edit last sent to the app. */
  sent: number;
  /** The edit the app last took. */
  heard: number;
  composing: boolean;
  focused: boolean;
  /** Which of a code's boxes last had focus. */
  box: number;
  /** The last tree that held the field, which its last change is checked against. */
  tree: ComposedNode;
  /** The input, or what holds a code's boxes. */
  element: HTMLElement;
  pause: ReturnType<typeof setTimeout> | undefined;
}

const layout = (node: ComposedNode | undefined): unknown => node && [node.id, node.component, node.children.map(layout)];

const nothingFocused = () => !document.activeElement || document.activeElement === document.body;

function forgetAfterCommit(parts: Parts): void {
  queueMicrotask(() => {
    parts.focus = parts.selection = parts.button = parts.caret = null;
    parts.around.clear();
    parts.saved.clear();
    for (const [parent, undo] of parts.own.parents) {
      if (parent.isConnected && [...parts.kept.values()].some(({ host }) => parent.contains(host))) continue;
      undo();
      parts.own.parents.delete(parent);
    }
    // What an element on the page could not reach by now, it is too short for. A hidden one gets its turn when it shows.
    for (const { scrolls, scrolled } of parts.kept.values()) {
      for (const element of scrolls.keys()) {
        if (isDrawn(element)) scrolls.delete(element);
        else element.addEventListener("scroll", scrolled);
      }
    }
  });
}

/** The first read of a commit counts: once React has taken things out, the browser may have cut the offset short. */
function saveScroll(parts: Parts, into: Map<Element, Offset>, element: Element): void {
  const { scrollLeft: left, scrollTop: top } = element;
  if (parts.saved.has(element)) return;
  parts.saved.add(element);
  const drawn = isDrawn(element);
  if (drawn) parts.own.offsets.set(element, { left, top });
  const offset = drawn ? { left, top } : parts.own.offsets.get(element);
  if (!offset) return;
  into.set(element, { left: offset.left, top: offset.top });
}

/** Setting the page's selection would take the caret out of a focused field, where the browser or React puts it back itself. */
const caretInField = () => typeof (document.activeElement as HTMLInputElement).selectionStart === "number";

const readSelection = (): Selected => {
  const { anchorNode, anchorOffset, focusNode, focusOffset } = document.getSelection()!;
  return [anchorNode, anchorOffset, focusNode, focusOffset];
};

/** Reads where the person is in a part, while it is still in the page. */
function savePlace(parts: Parts, { host, scrolls }: Kept): void {
  if (host.contains(document.activeElement)) parts.focus = document.activeElement as HTMLElement;
  const selected = readSelection();
  if (!caretInField() && (host.contains(selected[0]) || host.contains(selected[2]))) parts.selection ??= selected;
  for (const element of host.querySelectorAll("*")) saveScroll(parts, scrolls, element);
  for (let around = host.parentElement; around; around = around.parentElement) {
    if (!parts.around.has(around)) parts.around.set(around, { left: around.scrollLeft, top: around.scrollTop });
  }
}

/** Notes offsets as they change, in a part and in the parts inside it: a scroll event does not bubble, but it can be captured. */
function noteScrolls({ own }: Parts, host: HTMLElement): void {
  host.addEventListener("scroll", ({ target }) => {
    if (!isDrawn(target as Element)) return;
    const { scrollLeft: left, scrollTop: top } = target as Element;
    own.offsets.set(target as Element, { left, top });
  }, true);
  own.observer!.observe(host, { attributes: true, attributeFilter: ["hidden", "style", "class"], subtree: true });
}

const movingParents = new WeakMap<Element, { readers: Set<(node: Node, moved?: boolean) => void>; undo: () => void }>();

/** React can reorder a reused child without calling its refs or waiting for scroll and selection events. */
function readBeforeMove(parts: Parts, parent: Element): void {
  if (parts.own.parents.has(parent)) return;
  let watched = movingParents.get(parent);
  if (!watched) {
    const readers = new Set<(node: Node, moved?: boolean) => void>();
    const append = parent.appendChild;
    const insert = parent.insertBefore;
    const appendDescriptor = Object.getOwnPropertyDescriptor(parent, "appendChild");
    const insertDescriptor = Object.getOwnPropertyDescriptor(parent, "insertBefore");
    const ownAppend = function <T extends Node>(this: Element, node: T): T {
      readers.forEach((read) => read(node));
      const result = append.call(this, node) as T;
      readers.forEach((read) => read(node, true));
      return result;
    };
    const ownInsert = function <T extends Node>(this: Element, node: T, before: Node | null): T {
      readers.forEach((read) => read(node));
      const result = insert.call(this, node, before) as T;
      readers.forEach((read) => read(node, true));
      return result;
    };
    parent.appendChild = ownAppend;
    parent.insertBefore = ownInsert;
    watched = { readers, undo: () => {
      if (parent.appendChild === ownAppend) {
        if (appendDescriptor) Object.defineProperty(parent, "appendChild", appendDescriptor);
        else delete (parent as Partial<Element>).appendChild;
      }
      if (parent.insertBefore === ownInsert) {
        if (insertDescriptor) Object.defineProperty(parent, "insertBefore", insertDescriptor);
        else delete (parent as Partial<Element>).insertBefore;
      }
      movingParents.delete(parent);
    } };
    movingParents.set(parent, watched);
  }
  const read = (node: Node, moved = false) => {
    if (!node.isConnected) return;
    if (moved) {
      for (const [element, offset] of parts.around) offset.restored = { left: element.scrollLeft, top: element.scrollTop };
      return;
    }
    for (const kept of parts.kept.values()) {
      if (node.contains(kept.host)) savePlace(parts, kept);
    }
  };
  watched.readers.add(read);
  parts.own.parents.set(parent, () => {
    watched.readers.delete(read);
    if (!watched.readers.size) watched.undo();
  });
}

/** Watches what a part draws around a child part, in the part or in its portal, which can be anywhere in the page. */
function watchMoves(parts: Parts, slot: Element): void {
  const { own } = parts;
  const around = slot.parentElement!.closest(`${screenRoot}, [data-slot="ouro-screen-part"]`) ?? document.body;
  // Stryker disable next-line ConditionalExpression: only the tree moves what the screen itself draws, and those records are thrown away; not watching saves making them.
  if (around.matches(screenRoot)) return;
  own.observer!.observe(around, { childList: true, subtree: true });
  for (let parent = slot.parentElement; parent; parent = parent === around ? null : parent.parentElement) readBeforeMove(parts, parent);
}

/** Puts back the place in the child parts that their parent part has moved by itself. */
function settleMoves(parts: Parts, records: MutationRecord[]): void {
  const { own, kept } = parts;
  const added = records.flatMap((record) => [...record.addedNodes]);
  const moved = [...kept.values()].filter(({ host }) => added.some((element) => element.contains(host)));
  // Stryker disable next-line ConditionalExpression: with nothing moved there is nothing to put back; leaving early saves the work.
  if (!moved.length) {
    restorePlaces(parts);
    return;
  }
  for (const { host, scrolls } of moved) {
    for (const element of host.querySelectorAll("*")) {
      const saved = scrolls.get(element);
      if (saved && !saved.restored && isDrawn(element) && (element.scrollLeft || element.scrollTop)) scrolls.delete(element);
      if (!saved) {
        const offset = own.offsets.get(element);
        if (offset && !element.scrollLeft && !element.scrollTop) scrolls.set(element, { left: offset.left, top: offset.top });
      }
    }
  }
  if (!parts.selection && !caretInField() && own.selection && leftBehind(own.selection, moved)) parts.selection = own.selection;
  if (parts.selection && !leftBehind(parts.selection, moved)) parts.selection = null;
  restorePlaces(parts);
}

/** Whether a move took a noted selection out of the page and the app has not selected something since: both ends are where the browser leaves them. */
function leftBehind([anchor, , focus]: Selected, moved: Kept[]): boolean {
  const inMoved = (node: Node | null) => moved.some(({ host }) => host.contains(node));
  // An end inside what moved falls to an element that was around it.
  const left = (now: Node | null, noted: Node | null) => !now || (inMoved(noted) ? moved.some(({ host }) => now.contains(host)) : now === noted);
  const now = document.getSelection()!;
  return (inMoved(anchor) || inMoved(focus)) && left(now.anchorNode, anchor) && left(now.focusNode, focus);
}

const isDrawn = (element: Element) => element.getClientRects().length > 0;

const within = (node: Node, offset: number) => Math.min(offset, node.nodeType === Node.TEXT_NODE ? node.nodeValue!.length : node.childNodes.length);

function restoreScrolls(parts: Parts, { scrolls }: Kept): void {
  for (const [element, offset] of scrolls) {
    if (!isDrawn(element)) {
      offset.restored = { left: element.scrollLeft, top: element.scrollTop };
      continue;
    }
    const { left, top } = offset;
    if (chosePlace(element, offset)) {
      scrolls.delete(element);
      continue;
    }
    const away = () => Math.trunc(element.scrollLeft - left) || Math.trunc(element.scrollTop - top);
    // Only what the move reset: setting an offset stops a smooth scroll.
    if (away()) element.scrollTo({ left, top, behavior: "instant" });
    offset.restored = { left: element.scrollLeft, top: element.scrollTop };
    // One that is still too short may be waiting for a part inside it, or be hidden.
    if (away()) continue;
    scrolls.delete(element);
    parts.saved.delete(element);
  }
}

/** A retry must not undo a place chosen after the previous, possibly clamped restoration. */
function chosePlace(element: Element, { left, top, restored }: Offset): boolean {
  if (!restored || element.scrollLeft === restored.left && element.scrollTop === restored.top) return false;
  const fits = (value: number, maximum: number) => Math.max(-maximum, Math.min(value, maximum));
  return element.scrollLeft !== fits(left, element.scrollWidth - element.clientWidth) || element.scrollTop !== fits(top, element.scrollHeight - element.clientHeight);
}

/** Puts focus back in a field that has just been put in the page, and scrolls nothing. */
function focusAgain(field: HTMLElement): void {
  // Safari scrolls to the caret a frame later, whatever preventScroll says, when it has not laid out what moved.
  // Stryker disable next-line CallExpression: only Safari does that, and mutants run in Chromium.
  field.getBoundingClientRect();
  field.focus({ preventScroll: true });
}

function restorePlaces(parts: Parts): void {
  parts.kept.forEach((kept) => restoreScrolls(parts, kept));
  // Nothing happens while its part has yet to take its place in another.
  if (parts.focus && nothingFocused()) focusAgain(parts.focus);
  // Only what was cut short: the browser itself moves a scroller on when something is added above. Safari does that
  // to a cut one too, as the part that was missing returns.
  for (const [element, around] of parts.around) {
    if (chosePlace(element, around)) {
      parts.around.delete(element);
      continue;
    }
    const { left, top } = around;
    const short = () => Math.trunc(Math.abs(left) - Math.abs(element.scrollLeft)) > 0 || Math.trunc(Math.abs(top) - Math.abs(element.scrollTop)) > 0;
    around.cut ||= short();
    if (around.cut) element.scrollTo({ left, top, behavior: "instant" });
    around.restored = { left: element.scrollLeft, top: element.scrollTop };
    if (!short()) parts.around.delete(element);
  }
  forgetAfterCommit(parts);
  if (!parts.selection) return;
  const [anchor, anchorOffset, end, endOffset] = parts.selection;
  // It may be in a part that has yet to take its place in another.
  if (!anchor!.isConnected || !end!.isConnected) return;
  document.getSelection()!.setBaseAndExtent(anchor!, within(anchor!, anchorOffset), end!, within(end!, endOffset));
  parts.selection = null;
}

const controls = "a[href], button, input, select, textarea, [tabindex]";

/** A label's words, without a list's options or anything else a control in it says. */
function wordsOf(label: Element | undefined): string | null | undefined {
  const words = label?.cloneNode(true) as Element | undefined;
  words?.querySelectorAll(controls).forEach((control) => control.remove());
  return words?.textContent;
}

/** What tells a control from the others in its part, in the server's HTML and in the browser's, where a name made with `useId` differs. */
const kindOf = (control: HTMLInputElement) => JSON.stringify([control.tagName, control.type, control.name?.split(/_r_\w*_/i), control.getAttribute("aria-label"), wordsOf(control.labels?.[0]), control.placeholder, /radio|checkbox/.test(control.type) && control.value]);

interface Control { control: HTMLInputElement; kind: string }

const controlsIn = (root: Element): Control[] => [...root.querySelectorAll<HTMLInputElement>(controls)].map((control) => ({ control, kind: kindOf(control) }));

/** Puts what a person typed, chose and focused in the server's HTML of a part into the part that takes its place. */
function carryOver(before: Control[], to: Element, focused: Element | null): void {
  const after = controlsIn(to);
  for (const { control: old, kind } of before) {
    const alike = (list: Control[]) => list.filter((other) => other.kind === kind).map(({ control }) => control);
    const now = alike(after)[alike(before).indexOf(old)];
    // With another number of them, there is no telling which is which.
    if (!now || alike(before).length !== alike(after).length) continue;
    if (old.checked !== old.defaultChecked && old.checked !== now.checked) now.click();
    if (old instanceof HTMLSelectElement) carryChoice(old, now as unknown as HTMLSelectElement);
    else if ("defaultValue" in old && old.type !== "file" && old.value !== old.defaultValue) {
      // The prototype's setter, so React sees a change and calls the part's onChange.
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(now), "value")!.set!.call(now, old.value);
      now.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (old === focused && nothingFocused()) {
      focusAgain(now);
      if (typeof old.selectionStart === "number") now.setSelectionRange(old.selectionStart, old.selectionEnd);
    }
  }
}

function carryChoice(old: HTMLSelectElement, now: HTMLSelectElement): void {
  const chosen = (select: HTMLSelectElement) => JSON.stringify([...select.selectedOptions].map((option) => option.value));
  if ([...old.options].every((option) => option.selected === option.defaultSelected) || chosen(old) === chosen(now)) return;
  const values = new Set([...old.selectedOptions].map((option) => option.value));
  if (![...values].every((value) => [...now.options].some((option) => option.value === value))) return;
  for (const option of now.options) option.selected = values.has(option.value);
  now.dispatchEvent(new Event("change", { bubbles: true }));
}

/** What can be open over the window: a dialog or a popover, in the page or in a portal. */
const overlays = ':modal, :popover-open, [aria-modal="true"], [role="dialog"], [role="alertdialog"]';

/** A tree that is drawn, and what its parts are kept in. */
interface Layer { key: number; drawing: Drawing; parts: Parts }

/** The layers drawn, from the back to the front: one, or more during a fade. Input goes to `current`. */
interface Shown { layers: Layer[]; current: Layer }

const idOf = ({ drawing }: Layer) => drawing.tree.id;

const isPage = ({ drawing }: Layer) => drawing.tree.component === "Screen.Page";

/** Whether `tree` is a page that is to fade in over the one before it, and is another page than that one. */
const followsByFade = (before: Layer, { id, component, props }: ComposedNode) => component === "Screen.Page" && props.fadesIn === true && isPage(before) && idOf(before) !== id;

// Stryker disable next-line UnaryOperator: `box` is read only once a control has lost focus, which sets it.
const noPlaces = (): Parts => ({ kept: new Map(), around: new Map(), saved: new Set(), own: { offsets: new WeakMap(), selection: null, observer: null, parents: new Map() }, focus: null, selection: null, button: null, caret: null, box: -1, typing: new Map() });

const alone = ({ current }: Shown): Shown => ({ layers: [current], current });

/** Which pages are drawn, and which one is current. New words on a page change neither. */
const stage = ({ layers, current }: Shown) => JSON.stringify([layers.map(idOf), idOf(current)]);

/** What to draw once the host has given `drawing`. */
function arrange(shown: Shown | null, drawing: Drawing, reduced: boolean): Shown {
  const { tree } = drawing;
  // An app's own part can be the root too, and have a prop of its own called `fadesIn`.
  const { pages } = screenPages(shown && isPage(shown.current) && tree.component === "Screen.Page" ? { pages: shown.layers.map(idOf), current: idOf(shown.current) } : undefined, tree, reduced);
  const drawn = shown?.layers.find((layer) => idOf(layer) === tree.id);
  // One that doesn't fade in takes over the parts the two have in common. With reduced motion a page that would fade still starts afresh.
  const before = drawn ?? (shown && !followsByFade(shown.current, tree) ? shown.current : undefined);
  const current = before ? { ...before, drawing } : { key: shown ? Math.max(...shown.layers.map(({ key }) => key)) + 1 : 0, drawing, parts: noPlaces() };
  return { current, layers: pages.map((id) => id === tree.id ? current : shown!.layers.find((layer) => idOf(layer) === id)!) };
}

function fadeOf({ layers, current }: Shown, layer: Layer): PageFade | undefined {
  if (layers.length === 1) return undefined;
  return layer === current ? "full" : "clear";
}

interface ScreenRootProps {
  className?: string | undefined;
  shown: Shown | null;
  /** The fade between the pages drawn has ended. */
  onFaded: () => void;
  children: ReactNode;
}

class ScreenRoot extends Component<ScreenRootProps> {
  private readonly root = createRef<HTMLDivElement>();
  private fades = 0;
  private toStart = false;

  /** The pages in the document, by id, from the back to the front. Empty when the screen isn't a page. */
  private pages({ layers }: Shown): Map<string, HTMLElement> {
    const elements = this.root.current!.querySelectorAll<HTMLElement>(':scope > [data-slot="ouro-screen-page"]');
    return new Map([...elements].map((element, index) => [idOf(layers[index]!), element]));
  }

  // React can move an element among its siblings without unmounting its slot, so read the places before it does.
  override getSnapshotBeforeUpdate({ shown: previous }: ScreenRootProps): { place: ReturnType<typeof readPlace>; stands: null } | { place: ReturnType<typeof readPlace>; stands: ReturnType<typeof readPages>; covered: boolean } | null {
    const { shown } = this.props;
    // Stryker disable next-line ConditionalExpression: with the same pages there is nothing to put back; stopping here only saves the reading.
    if (!previous || !shown || previous === shown) return null;
    for (const { key, drawing, parts } of shown.layers) {
      // Stryker disable next-line ConditionalExpression: another page's layout is never the same, so its places are only read more often than they have to be.
      const before = previous.layers.find((layer) => layer.key === key);
      // Stryker disable next-line ConditionalExpression: when nothing moves, reading the places only puts back what is there; not reading them saves the layout it forces.
      if (before && JSON.stringify(layout(before.drawing.tree)) !== JSON.stringify(layout(drawing.tree))) parts.kept.forEach((kept) => savePlace(parts, kept));
    }
    const pages = this.pages(previous);
    const id = idOf(previous.current);
    const [from, to] = [previous.current.drawing.tree, shown.current.drawing.tree];
    // The end of a fade moves nothing, and putting a place back would stop a smooth scroll on its way.
    const place = from === to ? null : readPlace(pages.get(id)!, from, to);
    return stage(previous) === stage(shown) ? { place, stands: null } : { place, stands: readPages(pages, id), covered: [...document.querySelectorAll(overlays)].some((over) => !over.contains(pages.get(id)!)) };
  }

  override componentDidUpdate({ shown: previous }: ScreenRootProps, _: unknown, before: ReturnType<ScreenRoot["getSnapshotBeforeUpdate"]>): void {
    if (!before) return;
    const shown = this.props.shown!;
    const { tree } = shown.current.drawing;
    const pages = this.pages(shown);
    if (before.place) keepPlace(pages.get(tree.id)!, tree, before.place);
    if (!before.stands) return;
    keepPages(pages, tree.id, before.stands);
    // Another page starts at its top, and one that was still there comes back to where it was.
    if (isPage(shown.current) && idOf(previous!.current) !== tree.id) window.scrollTo({ top: before.stands.get(tree.id)?.scroll ?? 0, behavior: "instant" });
    if (followsByFade(previous!.current, tree)) this.toStart = true;
    // What a page opened over the window would stay there, and in use, while the page fades. So both go at once.
    if (before.covered && pages.size > 1) return this.props.onFaded();
    if (this.toStart) focusStart(pages.get(tree.id)!);
    this.toStart = false;
    // Stryker disable next-line UpdateOperator: any other number tells this fade from the last.
    const fade = ++this.fades;
    // Stryker disable next-line ConditionalExpression,EqualityOperator: a page that is alone would only be drawn once more.
    if (pages.size > 1) void Promise.allSettled([...pages.values()].flatMap((page) => page.getAnimations()).map((animation) => animation.finished)).then(() => {
      // Another change cancels what ran, and waits for its own.
      if (fade === this.fades) this.props.onFaded();
    });
  }

  override render(): ReactNode {
    return <div ref={this.root} data-ouro="ouro-screen" data-slot="ouro-screen" className={cn("min-w-0 outline-none", this.props.className)}>{this.props.children}</div>;
  }
}

function missingParts(node: ComposedNode, parts: NonNullable<OuroScreenProps["components"]>, at = ""): TreeProblem[] {
  const problems: TreeProblem[] = [];
  if (node.component.startsWith("App.") && (!Object.hasOwn(parts, node.component) || !parts[node.component])) {
    problems.push({ path: `${at}/component`, message: `${node.component} needs a component in OuroScreen's components map.` });
  } else if (!node.component.startsWith("App.") && !builtins.has(node.component)) {
    problems.push({ path: `${at}/component`, message: `${node.component} has no OuroScreen renderer.` });
  }
  node.children.forEach((child, index) => problems.push(...missingParts(child, parts, `${at}/children/${index}`)));
  return problems;
}

function answerProblems({ catalog, parts }: Pick<Drawing, "catalog" | "parts">, tree: ComposedNode): TreeProblem[] {
  const found = screenTreeProblems(catalog, tree);
  return found.length ? found : missingParts(tree, parts);
}

/**
 * Preview: draws an app's own screen from core's validated screen tree.
 *
 * Use `ComposedSurface` instead for a card an agent sends.
 *
 * A `Screen.Page` fills the window and the document scrolls it, so render it with nothing around it. While it shows, it
 * sets the document's title and `theme-color`. Its `footer` stays at the bottom of the window, above an on-screen
 * keyboard, and comes after the rest of the page when it would leave less than half of the window for that.
 *
 * A page with `fadesIn` fades in over the page before it, and can be used from the first moment. With reduced motion, or with a dialog or popover open, it is simply there.
 * @claim "Its `footer` stays at the bottom of the window" registry/ouro/components/ouro/ouro-screen/ouro-screen.footer.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.footer.test.tsx::the footer of OuroScreen's page > is at the bottom from margin to margin when everything fits, and doesn't move when what is above it grows)
 * @claim "above an on-screen keyboard" registry/ouro/components/ouro/ouro-screen/ouro-screen.footer.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.footer.test.tsx::the footer of OuroScreen's page > with an on-screen keyboard > sits on the keyboard, also while what shows of the window moves, and goes back down with it)
 * @claim "comes after the rest of the page when" registry/ouro/components/ouro/ouro-screen/ouro-screen.footer.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.footer.test.tsx::the footer of OuroScreen's page > with an on-screen keyboard > comes after the rest on a phone on its side, at the bottom when little is there, and keeps a press in progress)
 * @claim "A `Screen.Page` fills the window and the document scrolls it" registry/ouro/components/ouro/ouro-screen/ouro-screen.page.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.page.test.tsx::OuroScreen's page > stays at the top while the document scrolls, and adds no scroller of its own)
 * @claim "While it shows, it sets the document's title and `theme-color`." registry/ouro/components/ouro/ouro-screen/ouro-screen.page.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.page.test.tsx::OuroScreen's page > gives the window the page's title, colour and pull while it shows, and gives back what was there)
 * @claim "A page with `fadesIn` fades in over the page before it" registry/ouro/components/ouro/ouro-screen/ouro-screen.fade.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.fade.test.tsx::OuroScreen's fade between pages > takes the new page from clear to full over the one before, which stays as it is, in the platform's time and curve)
 * @claim "can be used from the first moment" registry/ouro/components/ouro/ouro-screen/ouro-screen.fade.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.fade.test.tsx::OuroScreen's fade between pages > gives a press to the new page, also where the one before is drawn in front)
 * @claim "With reduced motion, or with a dialog or popover open, it is simply there." registry/ouro/components/ouro/ouro-screen/ouro-screen.fade.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.fade.test.tsx::OuroScreen's fade between pages > starts each page afresh with reduced motion, and takes a screen reader to each one's title) verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.fade.test.tsx::OuroScreen's fade between pages > has a page's open dialog go with it at once, and takes focus to the new title: %s)
 *
 * @group Display
 * @example
 * <OuroScreen catalog={catalog} tree={tree} onEvent={handleEvent} onProblems={reportProblems} />
 */
export function OuroScreen({ catalog, tree, components = noParts, onEvent, onProblems, onError, className }: OuroScreenProps): JSX.Element {
  // Stryker disable next-line StringLiteral: the empty one is for production only; the check never runs there.
  useAppearanceClassNameCheck("OuroScreen", className, process.env.NODE_ENV !== "production" ? "<OuroScreen className=\"max-w-md\" />" : /* istanbul ignore next @preserve -- production only */ "");
  // Stryker disable next-line StringLiteral: the name goes before this component's own messages, and it has none.
  useDevWarnings("OuroScreen", process.env.NODE_ENV !== "production" ? () => [] : /* istanbul ignore next @preserve -- production only */ undefined);
  // The app's answer to an event is the newest tree, so it is drawn until the app publishes another. What a person sees
  // is then always what their next event is checked against.
  const [answered, setAnswered] = useState<{ answer: ComposedNode; over: ComposedNode } | null>(null);
  const problems = useMemo(() => answerProblems({ catalog, parts: components }, tree), [catalog, tree, components]);
  // A tree with problems is not drawn, so it takes no answer off the screen either.
  const answer = answered && (answered.over === tree || problems.length) ? answered.answer : null;
  const answerFits = useMemo(() => !answerProblems({ catalog, parts: components }, answer!).length, [catalog, answer, components]);
  if (answered && !answerFits) setAnswered(null);
  else if (answered && answered.over !== tree) setAnswered({ ...answered, over: tree });
  const source = answerFits ? answer! : tree;
  const reduced = useReducedMotion();
  const [held, setHeld] = useState<Shown | null>(null);
  let shown = held;
  let drawing = held && held.current.drawing;
  if ((answerFits || !problems.length) && (!drawing || drawing.source !== source || drawing.catalogSource !== catalog || drawing.parts !== components)) {
    drawing = { source, catalogSource: catalog, parts: components, tree: structuredClone(source), catalog: structuredClone(catalog) };
    shown = arrange(held, drawing, reduced);
  }
  if (shown && reduced && shown.layers.length > 1) shown = alone(shown);
  if (shown !== held) setHeld(shown);

  // Stryker disable next-line ObjectLiteral: the first layout effect fills it in before anything reads it.
  const live = useRef<Live>({ tree: null, drawing: null, raw: null, onEvent, onProblems, onError });
  const published = useRef(new WeakSet<ComposedNode>());
  const waiting = useRef(new Set<Waiting>());
  const told = useRef<string | null>(null);
  const gone = useRef<boolean>(undefined);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [commit, setCommit] = useState<{ reached: () => void } | null>(null);
  const unreached = useRef<{ reached: () => void } | null>(null);
  const tell = useCallback((found: TreeProblem[]) => {
    told.current = JSON.stringify(found);
    live.current.onProblems(found);
  },
  // Stryker disable next-line ArrayDeclaration: any constant list runs this once.
  []);
  /** Checks events against `raw` from now on, and refuses a waiting one if what is `exact` is not as the person saw it. */
  const renew = useCallback((raw: ComposedNode) => {
    live.current.raw = raw;
    const { catalog } = live.current.drawing!;
    for (const item of waiting.current) {
      if (item.typed) continue;
      item.refused ||= [raw, item.drawn].some((tree) => inExact(catalog, tree, item.message.id)) && !!screenEventProblems(catalog, raw, item.message, item.drawn).length;
    }
  },
  // Stryker disable next-line ArrayDeclaration: any constant list runs this once.
  []);
  /** Settles once the event's turn is over: the app has answered it, or it was refused. */
  const enqueue = useCallback((item: Waiting): Promise<void> => {
    const { message, drawn } = item;
    waiting.current.add(item);
    queue.current = queue.current.then(async () => {
      // Stryker disable next-line CallExpression: a later tree would only be checked against an event that has gone.
      waiting.current.delete(item);
      const { drawing: newest, raw, onEvent: handle } = live.current;
      // What a person typed counts even after its field, or the whole screen, has gone.
      const { typed } = item;
      if ((gone.current && !typed) || item.refused) return;
      try {
        const field = typed && !gone.current && fieldIn(raw!, typed);
        // A field that is still here says what the app has. An app that started again may have lost what it took before.
        if (typed && (field ? editOf(field) : typed.heard) === message.value!.edit) return;
        if (screenEventProblems(newest!.catalog, typed && !field ? drawn : raw!, message, drawn).length) return;
        const next = await handle(message);
        if (typed) typed.heard = message.value!.edit as number;
        if (gone.current) return;
        const found = answerProblems(live.current.drawing!, next);
        if (found.length) return tell(found);
        const { tree: publishedNow } = live.current;
        // An earlier tree, or the one the handler started from: the app has gone on to another, or is about to publish it again.
        if ((published.current.has(next) || same(next, raw!)) && !same(next, publishedNow!)) {
          // It may publish it in a transition of any length, or never. The next press does not wait to find out.
          return await new Promise<void>((reached) => setCommit(unreached.current = { reached }));
        }
        told.current = null;
        setAnswered({ answer: next, over: publishedNow! });
        renew(structuredClone(next));
      } catch (error) {
        void reportFailure(error, live.current.onError);
      }
    });
    return queue.current;
  },
  // Stryker disable next-line ArrayDeclaration: both stay the same for good.
  [renew, tell]);
  useLayoutEffect(() => commit?.reached(), [commit]);
  useLayoutEffect(() => {
    const previous = live.current;
    live.current = { tree, drawing, raw: previous.raw, onEvent, onProblems, onError };
    published.current.add(tree);
    if (tree !== previous.tree && !problems.length) {
      return renew(drawing!.tree);
    }
    // Stryker disable next-line ConditionalExpression,LogicalOperator: what is drawn has been checked; checking it again at each drawing would only take time.
    if (!drawing || drawing === previous.drawing) return;
    // The app published nothing: the answer reached the page, or the catalog or the parts changed.
    const found = answerProblems(drawing, previous.raw!);
    if (!found.length) return;
    renew(drawing.tree);
    tell(found);
  });
  const typedIn = useRef<Shown | null>(null);
  const sendTyped = useCallback((field: Typing) => {
    const { id, text, edit, tree: drawn } = field;
    clearTimeout(field.pause);
    field.sent = edit;
    enqueue({ message: { id, event: "change", value: { text, edit } }, drawn, refused: false, typed: field });
  },
  // Stryker disable next-line ArrayDeclaration: enqueue stays the same for good.
  [enqueue]);
  /** Queues what a field that goes away says, unless that was queued before. */
  const sendUnsent = useCallback((field: Typing) => { if (field.sent !== field.edit) sendTyped(field); },
  // Stryker disable next-line ArrayDeclaration: it stays the same for good.
  [sendTyped]);
  /** Queues what the current page's fields say, before the app hears anything else. One the app still has by its turn is not sent again. */
  const sendAllTyped = useCallback(() => {
    typedIn.current?.current.parts.typing.forEach((field) => {
      // Another tab may have changed what's in a field nobody has typed in here.
      if (!field.edit) return;
      if (field.composing) finishWord(field);
      sendTyped(field);
    });
  },
  // Stryker disable next-line ArrayDeclaration: it stays the same for good.
  [sendTyped]);
  useLayoutEffect(() => {
    typedIn.current?.layers.forEach(({ parts }) => {
      const current = parts === shown!.current.parts;
      parts.typing.forEach((field, key) => {
        if (current && fieldIn(shown!.current.drawing.tree, field)) return;
        sendUnsent(field);
        // A page that fades out keeps what was typed, in case it comes back before it has gone.
        if (current) parts.typing.delete(key);
      });
    });
    typedIn.current = shown;
  }, [shown, sendUnsent]);
  useEffect(() => {
    // The page may never run again after this.
    const hidden = () => { if (document.visibilityState === "hidden") sendAllTyped(); };
    document.addEventListener("visibilitychange", hidden);
    // Stryker disable next-line ArrowFunction,StringLiteral: a listener left behind sends only typing that would go anyway, once; this frees its memory.
    return () => document.removeEventListener("visibilitychange", hidden);
  },
  // Stryker disable next-line ArrayDeclaration: it stays the same for good.
  [sendAllTyped]);
  // An insertion effect, because the others also clean up when a Suspense boundary only hides the screen.
  useInsertionEffect(() => {
    gone.current = false;
    return () => {
      typedIn.current?.layers.forEach(({ parts }) => parts.typing.forEach(sendUnsent));
      gone.current = true;
      // The tree it waits for never comes now, and the last words are behind it.
      unreached.current?.reached();
    };
  },
  // Stryker disable next-line ArrayDeclaration: it stays the same for good.
  [sendUnsent]);
  useEffect(() => {
    // By what they say, not by tree: an app that draws again when it is told may build an equal tree each time.
    if (!problems.length) told.current = null;
    else if (told.current !== JSON.stringify(problems)) tell(problems);
  }, [problems, tree, tell]);

  const send = (message: ScreenEventMessage, drawn: Drawing) => {
    sendAllTyped();
    return enqueue({ message, drawn: drawn.tree, refused: false });
  };
  const faded = useCallback(() => setHeld((now) => alone(now!)),
  // Stryker disable next-line ArrayDeclaration: any constant list makes this once.
  []);
  return <ScreenRoot className={className} shown={shown} onFaded={faded}>{shown?.layers.map((layer) => <ScreenDrawing key={layer.key} drawing={layer.drawing} fade={fadeOf(shown, layer)} send={send} sendTyped={sendTyped} parts={layer.parts} />)}</ScreenRoot>;
}

/** `tree` is the one the app publishes now, and `raw` the good one, published or answered, that events are checked against. */
interface Live extends Pick<OuroScreenProps, "onEvent" | "onProblems" | "onError"> {
  tree: ComposedNode | null;
  drawing: Drawing | null;
  raw: ComposedNode | null;
}

/** An event whose turn has not come, with the tree the person acted on. */
interface Waiting { message: ScreenEventMessage; drawn: ComposedNode; refused: boolean; typed?: Typing }

const same = (one: ComposedNode, other: ComposedNode) => JSON.stringify(one) === JSON.stringify(other);

const find = (node: ComposedNode, id: string): ComposedNode | undefined => node.id === id ? node : node.children.reduce<ComposedNode | undefined>((found, child) => found ?? find(child, id), undefined);

const fieldIn = (tree: ComposedNode, { id, component }: Typing): ComposedNode | undefined => {
  const node = find(tree, id);
  return node?.component === component ? node : undefined;
};

const holds = (node: ComposedNode, id: string): boolean => find(node, id) !== undefined;

/** Whether a node with this id is `exact`, or inside something that is. */
const inExact = (catalog: ScreenCatalog, node: ComposedNode, id: string): boolean =>
  holds(node, id) && (node.props.exact === true || catalog.components[node.component]!.exact === true || node.children.some((child) => inExact(catalog, child, id)));

async function reportFailure(error: unknown, onError: OuroScreenProps["onError"]): Promise<void> {
  try {
    if (!onError) reportError(error);
    else await onError(error);
  } catch (second) {
    reportError(second);
  }
}

type Send = (event: ScreenEventMessage, drawn: Drawing) => Promise<void>;

// React keeps a component's state only while its parent stays the same, and a screen's tree may give a part another
// parent. So the tree draws a slot for each app part and reaction ring, and the parts themselves are one flat list, keyed by
// node id. Each part's element is moved into its slot before any part's layout effects run. React never adds, moves or
// removes that element itself: it only handles the hidden div it started in. A portal for each part would
// keep the state too, but React would then tell handlers around the screen of one click once for every part around it.
function ScreenDrawing({ drawing, fade, send, sendTyped, parts }: Omit<Pen, "screen">): ReactNode {
  const screen = useId();
  const live = useLive();
  const pen: Pen = { drawing, fade, send, sendTyped, screen, parts };
  const drawn = keptNodes(drawing.tree);
  return <>
    {draw(drawing.tree, pen)}
    {live && drawn.length > 0 && <div hidden>
      <PlaceParts screen={screen} parts={parts} />
      {drawn.map((node) => <KeptPart key={node.id} id={node.id} parts={parts}>{drawPart(node, pen)}</KeptPart>)}
    </div>}
  </>;
}

interface Pen { drawing: Drawing; fade: PageFade | undefined; send: Send; sendTyped: (field: Typing) => void; screen: string; parts: Parts }

// Stryker disable next-line ArrowFunction: React takes no cleanup as well as one that does nothing.
const neverChanges = () => () => {};

/** False on the server and while React hydrates its HTML, also in a boundary that hydrates later. */
const useLive = () => useSyncExternalStore(
  neverChanges,
  () => true,
  // Stryker disable next-line ArrowFunction: undefined counts as false too.
  () => false,
);

/** Stateful parts, a parent before the ones inside it. */
const keptNodes = (node: ComposedNode): ComposedNode[] => [...(node.component.startsWith("App.") || node.component === "Screen.ReactionRing" ? [node] : []), ...node.children.flatMap(keptNodes)];

function fill(slot: Element, kept: Kept): void {
  if (kept.host.parentNode === slot) return;
  // Read while they are in the page: a label finds its field by id only there.
  const server = controlsIn(slot);
  const focused = document.activeElement;
  slot.replaceChildren(kept.host);
  queueMicrotask(() => carryOver(server, kept.host, focused));
}

/** First in the list of parts, so it moves them to their slots before their own layout effects run. */
class PlaceParts extends Component<{ screen: string; parts: Parts }> {
  private readonly marker = createRef<HTMLDivElement>();

  private readonly noteSelection = () => {
    this.props.parts.own.selection = readSelection();
  };

  override componentDidMount(): void {
    document.addEventListener("selectionchange", this.noteSelection);
    this.noteSelection();
    this.place();
  }

  override componentWillUnmount(): void {
    document.removeEventListener("selectionchange", this.noteSelection);
    this.props.parts.own.observer!.disconnect();
    this.props.parts.own.parents.forEach((undo) => undo());
    this.props.parts.own.parents.clear();
  }

  override componentDidUpdate(): void {
    this.place();
  }

  private place(): void {
    const { screen, parts } = this.props;
    const list = this.marker.current!.parentElement!;
    parts.own.observer ??= new MutationObserver((records) => settleMoves(parts, records));
    settleMoves(parts, parts.own.observer.takeRecords());
    for (const kept of list.querySelectorAll<HTMLElement>(":scope > [data-ouro-screen-part]")) {
      const id = kept.getAttribute("data-ouro-screen-part")!;
      if (parts.kept.has(id)) continue;
      const host = kept.firstElementChild as HTMLElement;
      parts.kept.set(id, keep(host));
      noteScrolls(parts, host);
    }
    // The slots in the screen. One that a part has just drawn, in itself or in a portal, fills itself: its ref runs after this.
    const slots = new Map([...list.parentElement!.querySelectorAll("[data-ouro-screen-slot]")].map((slot) => [slot.getAttribute("data-ouro-screen-slot"), slot]));
    for (const [id, kept] of parts.kept) {
      const slot = slots.get(screen + id);
      if (slot) fill(slot, kept);
    }
    // After them all: a part inside another is in the page, and gives it its height, only once both are in place.
    restorePlaces(parts);
    // These moves were the screen's own.
    parts.own.observer.takeRecords();
  }

  override render(): JSX.Element {
    return <div ref={this.marker} />;
  }
}

function KeptPart({ id, parts, children }: { id: string; parts: Parts; children: ReactNode }): JSX.Element {
  // An insertion effect, because a layout effect's cleanup also runs when a Suspense boundary only hides the screen.
  // Stryker disable next-line ArrayDeclaration: the id is this element's key, and a screen keeps its parts for good.
  useInsertionEffect(() => () => { parts.kept.delete(id); }, [id, parts]);
  return <div data-ouro-screen-part={id}><div data-slot="ouro-screen-part" className="contents">{children}</div></div>;
}

// One object for good: React would empty the slot again if it were given another.
// Stryker disable next-line StringLiteral: React leaves what the server drew alone while it hydrates, whatever this says.
const keptByScreen = { __html: "" };

const screenRoot = '[data-ouro="ouro-screen"]';

/** Keeps focus near where it stood when `element`, or anything around it, is about to go: on a control in the same dialog or screen, or on that itself. */
function keepFocusNear(element: Element): void {
  if (!element.contains(document.activeElement)) return;
  const regions: HTMLElement[] = [];
  for (let region = regionAround(element); region; region = region.matches(screenRoot) ? null : regionAround(region)) regions.push(region);
  // A part can draw its children in a portal, outside the screen: what stands in the page's body there is the region, then the body.
  if (!regions.length) regions.push(element.closest<HTMLElement>("body > *")!, document.body);
  // Only the outermost element that goes has a parent left to look in, and it is not known yet which that is.
  let going = element;
  for (const region of regions) {
    for (; going !== region; going = going.parentElement!) handOffFocus(going, { within: region });
    // Before looking further out: focus does not leave a dialog that stays.
    if (region !== document.body) queueMicrotask(() => focusRegion(region));
  }
}

const regionAround = (element: Element) => element.parentElement!.closest<HTMLElement>(`${screenRoot}, dialog, [role="dialog"], [role="alertdialog"]`);

function focusRegion(region: HTMLElement): void {
  if (!isDrawn(region) || !nothingFocused()) return;
  if (!region.hasAttribute("tabindex")) region.tabIndex = -1;
  region.focus({ preventScroll: true });
}

function Slot({ id, pen: { screen, parts }, children }: { id: string; pen: Pen; children: () => ReactNode }): JSX.Element {
  // Only for the server's HTML: a page that enforces Trusted Types refuses any HTML set as a string, even none.
  const live = useLive();
  const [fromServer] = useState(!live);
  // The ref, because the slot can come and go without the screen drawing: a parent part may take its children away,
  // or change what it wraps them in. Its cleanup runs while the slot is still in the page.
  const place = useCallback((slot: HTMLDivElement) => {
    const kept = parts.kept.get(id);
    if (kept) {
      // Before any part's effects, which may choose another place.
      settleMoves(parts, parts.own.observer!.takeRecords());
      fill(slot, kept);
      watchMoves(parts, slot);
      restorePlaces(parts);
      parts.own.observer!.takeRecords();
    }
    return () => {
      const leaving = parts.kept.get(id);
      if (leaving) savePlace(parts, leaving);
      keepFocusNear(slot);
    };
  },
  // Stryker disable next-line ArrayDeclaration: the id is this element's key, and a screen keeps its parts for good.
  [id, parts]);
  /* istanbul ignore next @preserve -- the server has no document (one that fakes it leaves the parts to the browser); the Next install test reads this HTML */
  // Stryker disable next-line ConditionalExpression,StringLiteral,ArithmeticOperator: tests run in a browser; the Next install test reads the server's HTML.
  if (typeof document === "undefined") return <div data-slot="ouro-screen-slot" data-ouro-screen-slot={screen + id} className="contents"><div data-slot="ouro-screen-part" className="contents">{children()}</div></div>;
  // The server's HTML for the part stays in the slot while React hydrates, until the part takes its place.
  return <div ref={place} data-slot="ouro-screen-slot" data-ouro-screen-slot={screen + id} className="contents" {...(fromServer && { suppressHydrationWarning: true, dangerouslySetInnerHTML: keptByScreen })} />;
}

/** Keeps focus by id: a control the tree moves is a new element, and one it removes hands focus to the control now in its place. */
function useKeptFocus(id: string, parts: Parts): (element: HTMLElement | null) => () => void {
  return useCallback((element) => {
    // React calls a ref that returns a cleanup only with the element.
    const control = element!;
    if (parts.button === id && nothingFocused()) {
      focusOn(control, parts.box);
      // The id may have moved on to a control with no caret.
      if (parts.caret && document.activeElement === control && caretInField()) (control as HTMLInputElement).setSelectionRange(...parts.caret);
    }
    return () => {
      if (control.contains(document.activeElement)) loseControl(parts, id, control);
      keepFocusNear(control);
    };
  },
  // Stryker disable next-line ArrayDeclaration: the id is this element's key, and a screen keeps its parts for good.
  [id, parts]);
}

function ScreenButton({ node: { id, props: p }, label, pen }: { node: ComposedNode; label: string | undefined; pen: Pen }): JSX.Element {
  // Not `disabled`, which would take focus from the person whose press turned the button off.
  const off = p.disabled === true;
  // As Button draws `disabled`: its main action, solid and primary, has a token of its own.
  const main = (p.variant ?? "solid") === "solid" && (p.tone ?? "primary") === "primary";
  const keepFocus = useKeptFocus(id, pen.parts);
  return <Button ref={keepFocus} data-ouro-control="ouro-screen" data-ouro-part="button" data-ouro-screen-node={id} aria-label={label} tone={p.tone as ButtonProps["tone"]} variant={p.variant as ButtonProps["variant"]} size={p.size as ButtonProps["size"]} aria-disabled={off || undefined} data-disabled={off || undefined} className={off ? cn("cursor-not-allowed", main ? "opacity-(--ouro-action-disabled-opacity,0.5)" : "opacity-50") : undefined} loading={p.busy === true} onClick={off ? undefined : (event) => void pen.send({ id, event: "press", origin: pressOrigin(event) }, pen.drawing)}>{p.label as string}</Button>;
}

function ScreenReaction({ node: { id, props: p }, label, pen }: { node: ComposedNode; label: string | undefined; pen: Pen }): JSX.Element {
  const keepFocus = useKeptFocus(id, pen.parts);
  return <Reaction ref={keepFocus} label={label ?? p.label as string} emoji={p.emoji as string} mine={p.mine === true} disabled={p.disabled === true} onPress={(event) => void pen.send({ id, event: "press", origin: pressOrigin(event) }, pen.drawing)} />;
}

const boxesIn = (control: HTMLElement) => [...control.querySelectorAll<HTMLInputElement>("[data-ouro-otp-slot]")];

/** A code takes focus in one of its boxes: the one that had it, or the first empty one when the code is shorter now. */
function focusOn(control: HTMLElement, box: number): void {
  const boxes = boxesIn(control);
  const end = boxes.findIndex(({ value }) => value === "");
  const last = end === -1 ? boxes.length - 1 : end;
  (boxes[box === -1 ? last : Math.min(box, last)] ?? control).focus({ preventScroll: true });
}

function loseControl(parts: Parts, id: string, control: HTMLElement): void {
  parts.button = id;
  parts.box = boxesIn(control).indexOf(document.activeElement as HTMLInputElement);
  // An email field has no caret to read, so its is null.
  if (control instanceof HTMLInputElement && control.selectionStart !== null) parts.caret = [control.selectionStart, control.selectionEnd];
  forgetAfterCommit(parts);
}

/** How long typing rests before the app hears of it, in milliseconds. */
const typingPause = 400;

const textOf = (node: ComposedNode) => (node.props.text ?? "") as string;
const editOf = (node: ComposedNode) => Number(node.props.edit ?? 0);

/** What a field shows: the tree's text when it answers the last edit, and otherwise what the person typed. */
const shownIn = (field: Typing | undefined, node: ComposedNode) => !field || (!field.composing && editOf(node) === field.edit) ? textOf(node) : field.text;

/** Losing focus is what makes a browser finish a half-composed word. */
function finishWord(field: Typing): void {
  field.element.blur();
  field.element.focus({ preventScroll: true });
  field.composing = false;
}

/** Shows typing at once and numbers the edits, so the app can answer late without undoing what was typed since. */
function useTyped<Control extends HTMLElement>(node: ComposedNode, { drawing, sendTyped, parts }: Pen, { valueIn, full }: {
  /** What the control says in the page. */
  valueIn: (control: Control) => string;
  /** Whether the field is full, so the app hears it at once. */
  full?: (text: string) => boolean;
}) {
  const { id } = node;
  const { typing } = parts;
  const key = `${node.component} ${id}`;
  const live = useLive();
  const [fromServer] = useState(!live);
  // Stryker disable next-line ArithmeticOperator: any other number draws again.
  const [, redraw] = useReducer((times: number) => times + 1, 0);
  const control = useRef<Control>(null);
  const ref = useMergedRef(useKeptFocus(id, parts), control);
  const rest = (field: Typing) => {
    clearTimeout(field.pause);
    if (!field.composing && field.sent !== field.edit) field.pause = setTimeout(() => sendTyped(field), typingPause);
  };
  const type = (text: string) => {
    const field = typing.get(key)!;
    field.text = text;
    field.edit += 1;
    if (full?.(text)) sendTyped(field);
    else rest(field);
    redraw();
  };
  const compose = (composing: boolean, became?: string) => {
    const field = typing.get(key)!;
    // Firefox says what the word became only after it ends, and drawing the old text first would lose it.
    const text = became ?? field.text;
    if (text !== field.text) type(text);
    field.composing = composing;
    rest(field);
    // A tree that came while the word was half composed is looked at again.
    redraw();
  };
  useLayoutEffect(() => {
    const element = control.current!;
    const field = typing.get(key);
    if (!field) {
      typing.set(key, { id, component: node.component, text: textOf(node), edit: editOf(node), sent: editOf(node), heard: editOf(node), composing: false, focused: element.contains(document.activeElement), box: boxesIn(element).indexOf(document.activeElement as HTMLInputElement), tree: drawing.tree, element, pause: undefined });
      // Typed in the server's HTML before the page started.
      if (fromServer && valueIn(element) !== textOf(node)) type(valueIn(element));
      return;
    }
    // The tree moved the field while a word was half composed, which ended it without an event.
    if (field.element !== element && field.composing) compose(false);
    Object.assign(field, { text: shownIn(field, node), tree: drawing.tree, element });
    // A browser takes focus from a field that is disabled without saying so. It comes back with the field.
    if (field.focused && nothingFocused()) focusOn(element, field.box);
  });
  return {
    ref,
    value: shownIn(typing.get(key), node),
    type,
    compose,
    onFocus: ({ target, currentTarget }: FocusEvent<HTMLElement>) => {
      const field = typing.get(key);
      if (field) Object.assign(field, { focused: true, box: boxesIn(currentTarget).indexOf(target as HTMLInputElement) });
    },
    onBlur: ({ target }: { target: EventTarget }) => { if (!(target as HTMLInputElement).disabled) typing.get(key)!.focused = false; },
  };
}

function ScreenTextField({ node, label, pen }: { node: ComposedNode; label: string | undefined; pen: Pen }): JSX.Element {
  const { id, props: p } = node;
  const { ref, value, type, compose, onFocus, onBlur } = useTyped<HTMLInputElement>(node, pen, { valueIn: (input) => input.value });
  return <TextField
    ref={ref}
    data-ouro-screen-node={id}
    aria-label={label}
    label={p.label as string}
    hideLabel={p.hideLabel === true}
    description={p.description as string | undefined}
    error={p.error as string | undefined}
    placeholder={p.placeholder as string | undefined}
    type={p.type as TextFieldProps["type"]}
    variant={p.variant as TextFieldProps["variant"]}
    size={p.size as TextFieldProps["size"]}
    required={p.required === true}
    clearable={p.clearable === true}
    disabled={p.disabled === true}
    value={value}
    onChange={(event) => type(event.currentTarget.value)}
    onCompositionStart={() => compose(true)}
    onCompositionEnd={(event) => compose(false, event.currentTarget.value)}
    onFocus={onFocus}
    onBlur={onBlur}
    onKeyDown={(event) => {
      // Safari ends the word before the Return that chose it, and marks that Return with 229.
      if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return;
      // A form around the screen is not what Return is for.
      event.preventDefault();
      if (!event.repeat) pen.send({ id, event: "submit" }, pen.drawing);
    }}
  />;
}

const isFullCode = (text: string) => text.length === 6;
/**
 * A phone may put the whole code in the first box. The commas `join` adds go with everything else that is no digit.
 * @claim "The commas `join` adds go with everything else that is no digit." registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen's code field > keeps a code put in the server's page before it started: %s)
 */
const codeIn = (boxes: HTMLElement) => boxesIn(boxes).map((box) => box.value).join().replace(/\D/g, "").slice(0, 6);

function ScreenOtpField({ node, label, pen }: { node: ComposedNode; label: string | undefined; pen: Pen }): JSX.Element {
  const { id, props: p } = node;
  const { ref, value, type, onFocus, onBlur } = useTyped<HTMLDivElement>(node, pen, { valueIn: codeIn, full: isFullCode });
  return <div ref={ref} data-slot="ouro-screen-otp-field" data-ouro-screen-node={id} role={label === undefined ? undefined : "group"} aria-label={label} onFocus={onFocus} onBlur={onBlur}
    // A form around the screen is not what Return is for.
    onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
  >
    <OtpField
      label={p.label as string}
      hideLabel={p.hideLabel === true}
      description={p.description as string | undefined}
      error={p.error as string | undefined}
      required={p.required === true}
      disabled={p.disabled === true}
      value={value}
      onValueChange={type}
    />
  </div>;
}

/** A row: its media and actions are the children those props name, and the rest are its content, in the tree's order. */
function ScreenItem({ node: { id, props: p, children }, label, pen }: { node: ComposedNode; label: string | undefined; pen: Pen }): JSX.Element {
  const keepFocus = useKeptFocus(id, pen.parts);
  const actions = (p.actions ?? []) as string[];
  const show = (child: ComposedNode) => draw(child, pen);
  const content = children.filter((child) => child.id !== p.media && !actions.includes(child.id));
  const press = (event: MouseEvent) => void pen.send({ id, event: "press", origin: pressOrigin(event) }, pen.drawing);
  const row = {
    title: label === undefined ? p.title as string : <><span aria-hidden="true">{p.title as string}</span><span data-slot="ouro-screen-item-label" className="sr-only">{label}</span></>,
    description: p.description as string | undefined,
    variant: p.variant as ItemProps["variant"],
    size: p.size as ItemProps["size"],
    mediaSize: p.mediaSize as ItemProps["mediaSize"],
    media: children.filter((child) => child.id === p.media).map(show)[0],
    content: content.length > 0 && <Stack gap="sm" className={columnClass}>{content.map(show)}</Stack>,
    actions: actions.length > 0 && actions.map((action) => show(children.find((child) => child.id === action)!)),
  };
  return p.pressable === true ? <Item {...row} onSelect={press} buttonRef={keepFocus} /> : <Item {...row} />;
}

function PageNode({ node, label, pen }: { node: ComposedNode; label: string | undefined; pen: Pen }): JSX.Element {
  const { id, props: p } = node;
  const { footer, rest } = pageParts(node);
  const show = (child: ComposedNode) => draw(child, pen);
  const keepFocus = useKeptFocus(id, pen.parts);
  return <ScreenPage props={p} label={label} fade={pen.fade} buttonRef={keepFocus} onRefresh={(origin) => pen.send({ id, event: "refresh", origin }, pen.drawing)} footer={footer.length > 0 && footer.map(show)}>{rest.map(show)}</ScreenPage>;
}

function drawPart(node: ComposedNode, pen: Pen): ReactNode {
  if (node.component === "Screen.ReactionRing") {
    const p = node.props;
    const centre = node.children.find((child) => child.id === p.centre);
    const reactions = node.children.filter((child) => child !== centre).map((child) => ({
      id: child.id,
      label: (child.props["@label"] ?? child.props.label) as string,
      emoji: child.props.emoji as string,
      mine: child.props.mine === true,
      disabled: child.props.disabled === true,
    }));
    return <ReactionRing label={(p["@label"] ?? p.label) as string} closeLabel={p.closeLabel as string | undefined} open={p.open === true} disabled={p.disabled === true} centre={centre && draw(centre, pen)} reactions={reactions} onPress={(id, event) => void pen.send({ id, event: "press", origin: pressOrigin(event) }, pen.drawing)} />;
  }
  const Part = pen.drawing.parts[node.component]!;
  return <Part node={node} emit={(event, value, origin) => void pen.send({ id: node.id, event, ...(value === undefined ? {} : { value }), ...(origin === undefined ? {} : { origin }) }, pen.drawing)}>{node.children.map((child) => draw(child, pen))}</Part>;
}

const holdsNothing = (node: ComposedNode): boolean => node.component === "Screen.Centered" && node.children.every(holdsNothing);

/** `centered` is for a centred group's own children: what is inside them stays as it was. */
function draw(node: ComposedNode, pen: Pen, centered = false): ReactNode {
  const p = node.props;
  const label = p["@label"] as string | undefined;
  const children = () => node.children.map((child) => draw(child, pen));
  const key = node.id;
  switch (node.component) {
    case "Card": {
      const [first, ...rest] = node.children;
      const media = first?.component === "Image" ? draw(first, pen) : undefined;
      return <Card key={key} aria-label={label} media={media}><Stack gap="md" className={columnClass}>{(media ? rest : node.children).map((child) => draw(child, pen))}</Stack></Card>;
    }
    case "Stack":
      return p.direction === "horizontal"
        ? <Row key={key} aria-label={label} wrap justify={centered ? "center" : undefined} gap={gaps[String(p.gap ?? "medium")]}>{children()}</Row>
        : <Stack key={key} aria-label={label} gap={gaps[String(p.gap)]} className={columnClass}>{children()}</Stack>;
    case "Heading":
      return <Heading key={key} data-slot="ouro-screen-heading" aria-label={label} align={centered ? "center" : undefined} className={centered ? centeredWordsClass : undefined} level={(p.level ?? 2) as 1 | 2 | 3}>{p.text as string}</Heading>;
    case "Text":
      return <Text key={key} data-slot="ouro-screen-text" aria-label={label} align={centered ? "center" : undefined} className={centered ? centeredWordsClass : undefined} tone={p.tone === "muted" ? "muted" : "default"}>{p.text as string}</Text>;
    case "Image":
      return <AspectRatio key={key} ratio={aspects[String(p.aspect ?? "landscape")]!}><img src={p.url as string} alt={label ?? p.description as string} /></AspectRatio>;
    case "Badge":
      return <Badge key={key} aria-label={label} tone={tones[String(p.tone)]}>{p.text as string}</Badge>;
    case "List": {
      const items = (p.items as string[]).map((item, index) => <li key={index}>{item}</li>);
      const listClass = "m-0 grid gap-1 ps-5 text-base text-foreground marker:text-muted-foreground";
      return p.ordered ? <ol key={key} data-slot="ouro-screen-list" aria-label={label} className={cn(listClass, "list-decimal")}>{items}</ol> : <ul key={key} data-slot="ouro-screen-list" aria-label={label} className={cn(listClass, "list-disc")}>{items}</ul>;
    }
    case "DescriptionList":
      return <DescriptionList key={key} aria-label={label} items={(p.items as { term: string; detail: string }[]).map((item) => ({ term: item.term, details: item.detail }))} />;
    case "Separator":
      return <Separator key={key} aria-label={label} />;
    case "Alert":
      return <Alert key={key} aria-label={label} tone={tones[String(p.tone ?? "info")]} title={p.title as string} description={p.text as string | undefined} />;
    case "Screen.Button":
      return <ScreenButton key={key} node={node} label={label} pen={pen} />;
    case "Screen.TextField":
      return <ScreenTextField key={key} node={node} label={label} pen={pen} />;
    case "Screen.OtpField":
      return <ScreenOtpField key={key} node={node} label={label} pen={pen} />;
    case "Screen.Item":
      return <ScreenItem key={key} node={node} label={label} pen={pen} />;
    case "Screen.Centered":
      // Hidden rather than left out: what keeps a reader's place pairs elements with the tree by their position.
      return <Stack key={key} align="center" gap={gaps[String(p.gap)]} hidden={holdsNothing(node)} className={centeredClass} data-ouro-allow="heading-hierarchy" data-ouro-allow-why="The title here is the page's message, drawn large on purpose; the page's own title sits in its bar at the bar's size.">{node.children.map((child) => draw(child, pen, true))}</Stack>;
    case "Screen.Page":
      return <PageNode key={key} node={node} label={label} pen={pen} />;
    case "Screen.Reaction":
      return <ScreenReaction key={key} node={node} label={label} pen={pen} />;
    default: {
      /* istanbul ignore next @preserve -- only the server calls it; the Next install test reads the server's HTML */
      // Stryker disable next-line ArrowFunction: only the server calls it; the Next install test reads the server's HTML.
      const serverPart = () => drawPart(node, pen);
      return <Slot key={key} id={node.id} pen={pen}>{serverPart}</Slot>;
    }
  }
}
