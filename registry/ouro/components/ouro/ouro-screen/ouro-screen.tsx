"use client";

import { Activity, Component, createRef, useCallback, useEffect, useId, useInsertionEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ComponentType, type FocusEvent, type JSX, type MouseEvent, type ReactNode, type RefObject } from "react";
import { Alert } from "@/registry/ouro/components/ouro/alert/alert";
import { AspectRatio } from "@/registry/ouro/components/ouro/aspect-ratio/aspect-ratio";
import { Badge } from "@/registry/ouro/components/ouro/badge/badge";
import { Button, type ButtonProps } from "@/registry/ouro/components/ouro/button/button";
import { Card } from "@/registry/ouro/components/ouro/card/card";
import { DescriptionList } from "@/registry/ouro/components/ouro/description-list/description-list";
import { OtpField } from "@/registry/ouro/components/ouro/otp-field/otp-field";
import { Item, type ItemProps } from "@/registry/ouro/components/ouro/item/item";
import { ScreenConfirmDialog, ScreenPage, ScreenSheet, ScreenTab, ScreenToasts } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen-parts";
import { ReactionRing } from "@/registry/ouro/components/ouro/reaction-ring/reaction-ring";
import { Reaction } from "@/registry/ouro/components/ouro/reaction-ring/reaction";
import { Separator } from "@/registry/ouro/components/ouro/separator/separator";
import { Spinner } from "@/registry/ouro/components/ouro/spinner/spinner";
import { Row } from "@/registry/ouro/components/ouro/stack/row";
import { Stack, type LayoutGap } from "@/registry/ouro/components/ouro/stack/stack";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";
import { Text } from "@/registry/ouro/components/ouro/text/text";
import { TextField, type TextFieldProps } from "@/registry/ouro/components/ouro/text-field/text-field";
import { screenEventProblems, screenTreeProblems, twoPagesLayout, type ComposedNode, type PagesRoom, type PagePlace, type ScreenCatalog, type ScreenEventMessage, type TreeProblem } from "@/registry/ouro/lib/ouro/a2ui-core";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { handOffFocus } from "@/registry/ouro/lib/ouro/focus-handoff";
import { resolveFoldPosture, type OuroFoldHinge, type OuroFoldRegion } from "@/registry/ouro/lib/ouro/fold-posture";
import { pressOrigin } from "@/registry/ouro/lib/ouro/press-origin";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { keepPlace, pageParts, readPlace } from "@/registry/ouro/lib/ouro/screen-place";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { useScreenKeyboard } from "@/registry/ouro/lib/ouro/use-screen-keyboard";

/** Props passed to an app's screen component. */
export interface OuroScreenPartProps {
  /** The validated, unmodified node. Its `id` is what the part is kept by: while the id is in the tree, the part stays mounted, wherever the tree puts it. One that moves into or out of a `Screen.Sheet` starts anew. */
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
  /**
   * A host-reported hinge and fold regions in the screen's coordinates.
   * Without a report or browser viewport segments there is no fold.
   * @claim "Without a report or browser viewport segments there is no fold." registry/ouro/components/ouro/ouro-screen/ouro-screen.two-pages.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.two-pages.test.tsx::OuroScreen TwoPages > uses the full window and measured tab column without losing drafts on another tab)
   */
  fold?: { hinge: OuroFoldHinge; regions: readonly OuroFoldRegion[] } | undefined;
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
const builtins = new Set(["Card", "Stack", "Heading", "Text", "Image", "Badge", "List", "DescriptionList", "Separator", "Alert", "Screen.Button", "Screen.TextField", "Screen.OtpField", "Screen.Item", "Screen.Page", "Screen.Centered", "Screen.TabView", "Screen.Tab", "Screen.TwoPages", "Screen.Toast", "Screen.ConfirmDialog", "Screen.Sheet", "Screen.ReactionRing", "Screen.Reaction"]);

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
  lists: number;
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

class ScreenRoot extends Component<{ className?: string | undefined; tree: ComposedNode | undefined; parts: Parts; trigger: RefObject<HTMLElement | null>; children: ReactNode }> {
  private readonly root = createRef<HTMLDivElement>();

  // React can move an element among its siblings without unmounting its slot, so read the places before it does.
  override getSnapshotBeforeUpdate({ tree: previous }: { tree: ComposedNode | undefined }): ReturnType<typeof readPlace> {
    const { tree, parts } = this.props;
    // Stryker disable next-line ConditionalExpression: when nothing moves, reading the places only puts back what is there; not reading them saves the layout it forces.
    if (JSON.stringify(layout(previous)) !== JSON.stringify(layout(tree))) parts.kept.forEach((kept) => savePlace(parts, kept));
    // Stryker disable next-line ConditionalExpression: a tree that has not changed moves nothing; not reading the rows saves the layout it forces.
    return tree === previous ? null : readPlace(this.root.current!, previous, tree);
  }

  override componentDidUpdate({ tree: previous }: { tree: ComposedNode | undefined }, _: unknown, place: ReturnType<typeof readPlace>): void {
    const { tree } = this.props;
    if (place) keepPlace(this.root.current!, tree!, place);
    // Another page starts at its top.
    else if (tree?.component === "Screen.Page" && previous && previous.id !== tree.id) window.scrollTo({ top: 0, behavior: "instant" });
  }

  override render(): ReactNode {
    return <div ref={this.root} data-ouro="ouro-screen" data-slot="ouro-screen" className={cn("min-w-0 outline-none", this.props.className)} onClickCapture={(event) => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest('[data-ouro-control="ouro-screen"][data-ouro-part="confirm-popup"]')) return;
      const owner = target.closest(screenRoot);
      if (owner && owner !== event.currentTarget) return;
      const control = target.closest<HTMLElement>(controls);
      if (control) this.props.trigger.current = control;
    }}>{this.props.children}</div>;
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
 * A root `Screen.TabView` holds the app's main pages. Choosing a tab shows its page before `onEvent` answers,
 * and going back sends another `select`. Keep the app's newest tree in every answer.
 * @claim "Its `footer` stays at the bottom of the window" registry/ouro/components/ouro/ouro-screen/ouro-screen.footer.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.footer.test.tsx::the footer of OuroScreen's page > is at the bottom from margin to margin when everything fits, and doesn't move when what is above it grows)
 * @claim "above an on-screen keyboard" registry/ouro/components/ouro/ouro-screen/ouro-screen.footer.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.footer.test.tsx::the footer of OuroScreen's page > with an on-screen keyboard > sits on the keyboard, also while what shows of the window moves, and goes back down with it)
 * @claim "comes after the rest of the page when" registry/ouro/components/ouro/ouro-screen/ouro-screen.footer.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.footer.test.tsx::the footer of OuroScreen's page > with an on-screen keyboard > comes after the rest on a phone on its side, at the bottom when little is there, and keeps a press in progress)
 * @claim "Choosing a tab shows its page before `onEvent` answers, and going back sends another `select`." registry/ouro/components/ouro/ouro-screen/ouro-screen.tabs.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.tabs.test.tsx::OuroScreen's main tabs > shows a choice before its answer and sends another select when going back, ignoring the older answer)
 * @claim "A `Screen.Page` fills the window and the document scrolls it" registry/ouro/components/ouro/ouro-screen/ouro-screen.page.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.page.test.tsx::OuroScreen's page > stays at the top while the document scrolls, and adds no scroller of its own)
 * @claim "While it shows, it sets the document's title and `theme-color`." registry/ouro/components/ouro/ouro-screen/ouro-screen.page.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.page.test.tsx::OuroScreen's page > gives the window the page's title, colour and pull while it shows, and gives back what was there)
 *
 * @group Display
 * @example
 * <OuroScreen catalog={catalog} tree={tree} onEvent={handleEvent} onProblems={reportProblems} />
 */
export function OuroScreen({ catalog, tree, components = noParts, onEvent, onProblems, onError, className, fold }: OuroScreenProps): JSX.Element {
  const trigger = useRef<HTMLElement>(null);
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
  const [held, setHeld] = useState<Drawing | null>(null);
  let drawing = held;
  if ((answerFits || !problems.length) && (!held || held.source !== source || held.catalogSource !== catalog || held.parts !== components)) {
    drawing = { source, catalogSource: catalog, parts: components, tree: structuredClone(source), catalog: structuredClone(catalog) };
    setHeld(drawing);
  }

  // Stryker disable next-line ObjectLiteral: the first layout effect fills it in before anything reads it.
  const live = useRef<Live>({ tree: null, drawing: null, raw: null, visibleTab: null, onEvent, onProblems, onError });
  const showTab = useCallback((tab: string | null) => { live.current.visibleTab = tab; }, []);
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
      item.refused ||= [raw, item.drawn].some((tree) => inExact(catalog, tree, item.message.id)) && !!screenEventProblems(catalog, latestForEvent(raw, item.message, live.current.visibleTab), item.message, item.drawn).length;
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
        if (screenEventProblems(newest!.catalog, typed && !field ? drawn : latestForEvent(raw!, message, live.current.visibleTab), message, drawn).length) return;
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
    live.current = { tree, drawing, raw: previous.raw, visibleTab: previous.visibleTab, onEvent, onProblems, onError };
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
  // Stryker disable next-line UnaryOperator: `box` is read only once a control has lost focus, which sets it.
  const [parts] = useState<Parts>(() => ({ kept: new Map(), around: new Map(), saved: new Set(), own: { offsets: new WeakMap(), selection: null, observer: null, parents: new Map(), lists: 0 }, focus: null, selection: null, button: null, caret: null, box: -1, typing: new Map() }));
  const sendTyped = useCallback((field: Typing) => {
    const { id, text, edit, tree: drawn } = field;
    clearTimeout(field.pause);
    field.sent = edit;
    enqueue({ message: { id, event: "change", value: { text, edit } }, drawn, refused: false, typed: field });
  },
  // Stryker disable next-line ArrayDeclaration: enqueue stays the same for good.
  [enqueue]);
  /** Queues what the fields say, before the app hears anything else. One the app still has by its turn is not sent again. */
  const sendAllTyped = useCallback(() => {
    for (const field of parts.typing.values()) {
      // Another tab may have changed what's in a field nobody has typed in here.
      if (!field.edit) continue;
      if (field.composing) finishWord(field);
      sendTyped(field);
    }
  },
  // Stryker disable next-line ArrayDeclaration: both stay the same for good.
  [sendTyped, parts]);
  const sendUnsent = useCallback((left: (field: Typing) => boolean) => {
    for (const [key, field] of parts.typing) {
      if (!left(field)) continue;
      if (field.sent !== field.edit) sendTyped(field);
      parts.typing.delete(key);
    }
  },
  // Stryker disable next-line ArrayDeclaration: both stay the same for good.
  [sendTyped, parts]);
  useLayoutEffect(() => {
    // With a field to look for, something has been drawn.
    sendUnsent((field) => !fieldIn(drawing!.tree, field));
  }, [drawing, sendUnsent]);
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
      sendUnsent(() => true);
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

  const closed = useRef(new Set<string>());
  const [pendingClose, setPendingClose] = useState<ReadonlySet<string>>(() => new Set());
  const send: Send = (message, drawn) => {
    sendAllTyped();
    return enqueue({ message, drawn: withoutNodes(drawn.tree, ({ id }) => closed.current.has(id)) ?? drawn.tree, refused: false });
  };
  const close: Close = async (id, drawn) => {
    const answered = send({ id, event: "close" }, drawn);
    closed.current.add(id);
    setPendingClose(new Set(closed.current));
    try { await answered; } finally {
      closed.current.delete(id);
      setPendingClose(new Set(closed.current));
    }
  };
  return <ScreenRoot className={className} tree={drawing?.tree} parts={parts} trigger={trigger}>{drawing && <ScreenDrawing drawing={drawing} send={send} sendTyped={sendTyped} close={close} pendingClose={pendingClose} parts={parts} showTab={showTab} fold={fold} trigger={trigger} />}</ScreenRoot>;
}

/** `tree` is the one the app publishes now, and `raw` the good one, published or answered, that events are checked against. */
interface Live extends Pick<OuroScreenProps, "onEvent" | "onProblems" | "onError"> {
  tree: ComposedNode | null;
  drawing: Drawing | null;
  raw: ComposedNode | null;
  visibleTab: string | null;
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
type Close = (id: string, drawn: Drawing) => Promise<void>;

function withoutNodes(node: ComposedNode, leave: (node: ComposedNode) => boolean): ComposedNode | undefined {
  if (leave(node)) return undefined;
  return { ...node, children: node.children.flatMap((child) => withoutNodes(child, leave) ?? []) };
}

// React keeps a component's state only while its parent stays the same, and a screen's tree may give a part another
// parent. So the tree draws a slot for each app part and reaction ring, and the parts themselves are one flat list, keyed by
// node id. Each part's element is moved into its slot before any part's layout effects run. React never adds, moves or
// removes that element itself: it only handles the hidden div it started in. A portal for each part would
// keep the state too, but React would then tell handlers around the screen of one click once for every part around it.
function ScreenDrawing({ drawing, send, sendTyped, close, pendingClose, parts, showTab, fold, trigger }: { drawing: Drawing; send: Send; sendTyped: Pen["sendTyped"]; close: Close; pendingClose: ReadonlySet<string>; parts: Parts; showTab: (tab: string | null) => void; fold: OuroScreenProps["fold"]; trigger: RefObject<HTMLElement | null> }): ReactNode {
  const screen = useId();
  const live = useLive();
  const measure = useRef<HTMLDivElement>(null);
  const room = usePagesRoom(measure, fold);
  const pen: Pen = { drawing, send, sendTyped, close, pendingClose, screen, parts, showTab, room, trigger };
  useLayoutEffect(() => {
    if (drawing.tree.component !== "Screen.TabView") showTab(null);
  }, [drawing, showTab]);
  if (drawing.tree.component === "Screen.TabView") return <><div ref={measure} data-slot="ouro-screen-room-measure" className="contents" /><ScreenToasts key="toasts" tree={drawing.tree} emit={(message) => void send(message, drawing)} /><TabsDrawing key={drawing.tree.id} pen={pen} live={live} /></>;
  const drawn = keptNodes(drawing.tree);
  return <>
    <div ref={measure} data-slot="ouro-screen-room-measure" className="contents" />
    <ScreenToasts key="toasts" tree={drawing.tree} emit={(message) => void send(message, drawing)} />
    {draw(drawing.tree, pen)}
    {live && <SheetsDrawing tree={drawing.tree} pen={pen} />}
    {live && drawn.length > 0 && <div hidden>
      <PlaceParts screen={screen} parts={parts} />
      {drawn.map((node) => <KeptPart key={node.id} id={node.id} parts={parts}><Activity mode={pageIsVisible(drawing.tree, node.id, room) ? "visible" : "hidden"}>{drawPart(node, pen)}</Activity></KeptPart>)}
    </div>}
  </>;
}

interface Pen { drawing: Drawing; send: Send; sendTyped: (field: Typing) => void; close: Close; pendingClose: ReadonlySet<string>; screen: string; parts: Parts; showTab: (tab: string | null) => void; room: PagesRoom; trigger: RefObject<HTMLElement | null>; active?: boolean; contained?: boolean; main?: boolean; globalCovers?: boolean; sheet?: boolean; tab?: string; owners?: ReadonlyMap<string, string> }

/** Read actual viewport segments only; the ordinary wide-window layout never invents a hinge. */
function browserFold(): OuroScreenProps["fold"] {
  const browser = window as Window & { getWindowSegments?: () => DOMRect[]; viewport?: { segments?: DOMRect[] }; devicePosture?: EventTarget & { type: string } };
  const segments = browser.viewport?.segments ?? browser.getWindowSegments?.();
  if (!segments || segments.length !== 2) return undefined;
  const [first, second] = [...segments].sort((a, b) => a.x - b.x || a.y - b.y) as [DOMRect, DOMRect];
  const upright = first.x !== second.x;
  const frame = upright
    ? { x: first.right, y: 0, width: second.left - first.right, height: Math.min(first.height, second.height) }
    : { x: 0, y: first.bottom, width: Math.min(first.width, second.width), height: second.top - first.bottom };
  const bent = browser.devicePosture?.type === "folded";
  return { hinge: bent ? { kind: "partiallyOpen", angleDegrees: 90 } : { kind: "fullyOpen" }, regions: [{ frame, isActive: bent }] };
}

function usePagesRoom(marker: React.RefObject<HTMLDivElement | null>, reported: OuroScreenProps["fold"]): PagesRoom {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [browser, setBrowser] = useState<OuroScreenProps["fold"]>();
  const keyboard = useScreenKeyboard();
  useLayoutEffect(() => {
    const root = marker.current!.parentElement!;
    const read = () => {
      const width = root.clientWidth;
      setSize((before) => {
        const available = root.parentElement?.style.height ? root.parentElement.clientHeight : window.innerHeight;
        const height = keyboard && before.height ? before.height : available;
        return before.width === width && before.height === height ? before : { width, height };
      });
      setBrowser(browserFold());
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(root);
    window.addEventListener("resize", read);
    const posture = (window as Window & { devicePosture?: EventTarget }).devicePosture;
    posture?.addEventListener("change", read);
    return () => { observer.disconnect(); window.removeEventListener("resize", read); posture?.removeEventListener("change", read); };
  }, [marker, keyboard]);
  const fold = reported ?? browser;
  if (!fold) return size;
  const posture = resolveFoldPosture({ size, ...fold });
  const upright = posture.kind === "book";
  const region = fold.regions.find(({ frame }) => upright ? frame.height >= size.height / 2 : frame.width >= size.width / 2);
  // Core also handles an inactive horizontal fold and a vertical fold in a tall window.
  const actual = region ?? fold.regions.find(({ frame }) => frame.height > frame.width);
  if (actual) {
    const vertical = actual.frame.height > actual.frame.width;
    const from = vertical ? actual.frame.x : actual.frame.y;
    return { ...size, fold: { runs: vertical ? "upright" : "across", from, to: from + (vertical ? actual.frame.width : actual.frame.height), bent: fold.hinge.kind === "partiallyOpen" } };
  }
  if (posture.kind === "tabletop" && posture.split.source === "screenMiddle") {
    const middle = size.height / 2;
    return { ...size, fold: { runs: "across", from: middle, to: middle, bent: true } };
  }
  return size;
}

function placesFor(node: ComposedNode, room: PagesRoom): PagePlace[] {
  return twoPagesLayout({ first: node.children[0]!.id, second: node.children[1]!.id, main: node.props.main as string, ...(typeof node.props.top === "string" && { top: node.props.top }) }, room);
}

function pageIsVisible(tree: ComposedNode, id: string, room: PagesRoom): boolean {
  if (tree.component === "Screen.TwoPages") return tree.children.some((page) => holds(page, id) && placesFor(tree, room).some((place) => place.page === page.id));
  return true;
}

function coversLiftedFor(tree: ComposedNode, id: string): boolean {
  if (tree.component === "Screen.TwoPages") return holds(tree, id);
  return tree.children.some((child) => coversLiftedFor(child, id));
}

interface TabPage { node: ComposedNode; drawing: Drawing }

const allNodes = (node: ComposedNode): ComposedNode[] => [node, ...node.children.flatMap(allNodes)];

/** Matches core's cover order, including the visual current tab in a cached drawing. */
function canonicalCover(node: ComposedNode, catalog: ScreenCatalog): ComposedNode | undefined {
  for (const child of [...node.children].reverse()) {
    if (node.component === "Screen.TabView" && child.id !== node.props.current) continue;
    const cover = canonicalCover(child, catalog);
    if (cover) return cover;
  }
  return catalog.components[node.component]?.covers ? node : undefined;
}

// The host can still name the page the person left. Its parts stay unmodified; only a valid root's visibility changes.
function withVisibleTab(tree: ComposedNode, tab: string | null): ComposedNode {
  if (tree.component !== "Screen.TabView" || !tab || !tree.children.some((child) => child.id === tab && child.children.length > 0)) return tree;
  return { ...tree, props: { ...tree.props, current: tab } };
}

// A select must not hide a cover by validating against the page it would reveal.
const latestForEvent = (tree: ComposedNode, event: ScreenEventMessage, tab: string | null): ComposedNode =>
  event.id === tree.id ? tree : withVisibleTab(tree, tab);

// A moved part, including a covering sheet, is no longer drawn in its former page.
const drawnInTab = (drawing: Drawing, tab: string, owners: ReadonlyMap<string, string>): Drawing => ({
  ...drawing,
  tree: withVisibleTab({ ...drawing.tree, children: drawing.tree.children.map((child) => child.id === tab
    ? { ...child, children: child.children.map((page) => pageWithoutMovedNodes(page, tab, owners)) } : child) }, tab),
});

function pageWithoutMovedNodes(node: ComposedNode, tab: string, owners: ReadonlyMap<string, string>): ComposedNode {
  const children = node.children.filter((child) => !owners.has(child.id) || owners.get(child.id) === tab).map((child) => pageWithoutMovedNodes(child, tab, owners));
  const footer = node.component === "Screen.Page" ? node.props.footer as readonly string[] | undefined : undefined;
  return { ...node, props: footer ? { ...node.props, footer: footer.filter((id) => children.some((child) => child.id === id)) } : node.props, children };
}

function TabsDrawing({ pen, live }: { pen: Pen; live: boolean }): JSX.Element {
  const { drawing, screen, parts, send, showTab } = pen;
  const tree = drawing.tree;
  const [stored, setStored] = useState<{ tree: ComposedNode | null; pages: Map<string, TabPage>; owners: ReadonlyMap<string, string> }>(() => ({ tree: null, pages: new Map(), owners: new Map() }));
  const pages = useMemo(() => {
    if (stored.tree === tree) return stored.pages;
    return new Map(tree.children.flatMap((tab): [string, TabPage][] => {
      const page = tab.children[0];
      const cached = stored.pages.get(tab.id);
      return page ? [[tab.id, { node: page, drawing }]] : cached ? [[tab.id, cached]] : [];
    }));
  }, [tree, drawing, stored]);
  const owners = useMemo(() => {
    const kept = new Set([...pages.values()].flatMap((page) => allNodes(page.node).map((node) => node.id)));
    // A moved node cannot return from an older cache when its destination later removes it.
    return new Map([
      ...[...stored.owners].filter(([id]) => kept.has(id)),
      ...tree.children.flatMap((tab) => tab.children.flatMap(allNodes).map((node): [string, string] => [node.id, tab.id])),
    ]);
  }, [tree, pages, stored]);
  if (stored.tree !== tree) setStored({ tree, pages, owners });
  const [chosen, setChosen] = useState<{ tab: string; origin: Drawing } | null>(null);
  const hasChosen = chosen && tree.children.some((tab) => tab.id === chosen.tab);
  if (chosen && !hasChosen) setChosen(null);
  const revision = useRef(0);
  const pending = useRef<number | null>(null);
  const current = hasChosen ? chosen!.tab : tree.props.current as string;
  useLayoutEffect(() => showTab(current), [current, showTab]);
  const root = useRef<HTMLDivElement>(null);
  const columnSize = useRef<HTMLDivElement>(null);
  const keyboard = useScreenKeyboard();
  const [column, setColumn] = useState(0);
  const room: PagesRoom = useMemo(() => ({ ...pen.room, tabs: column }), [pen.room, column]);
  const currentPage = pages.get(current)?.node;
  const paired = currentPage?.component === "Screen.TwoPages";
  const pairedPlaces = paired ? placesFor(currentPage, room) : [];
  const foldTabs = paired && column > 0 && pairedPlaces.some((place) => place.start < column);
  useLayoutEffect(() => {
    const element = root.current!;
    const bar = element.querySelector<HTMLElement>('[data-slot="ouro-screen-tab-bar"]')!;
    const measure = () => element.style.setProperty("--ouro-tab-bar-height", `${bar.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const element = root.current!;
    const measure = () => setColumn(window.innerWidth >= 768 ? columnSize.current!.offsetWidth : 0);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(columnSize.current!);
    return () => observer.disconnect();
  }, []);
  const choose = (tab: string, event: MouseEvent) => {
    if (tab === current) {
      const pane = currentPage?.component === "Screen.TwoPages"
        ? root.current!.querySelector<HTMLElement>(`[data-tab-page="${CSS.escape(current)}"] [data-two-page="${CSS.escape(currentPage.props.main as string)}"]:not([hidden])`)
        : null;
      if (pane) pane.scrollTo({ top: 0, behavior: "instant" });
      else window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    const origin = drawnInTab(pages.get(current)?.drawing ?? chosen?.origin ?? drawing, current, owners);
    const message: ScreenEventMessage = { id: tree.id, event: "select", value: { tab }, origin: pressOrigin(event) };
    // Cached tab names can be older. Check the visible target here, and the requested name against the latest root.
    if (screenEventProblems(origin.catalog, origin.tree, message, origin.tree).some((problem) => problem.path === "/id")) return;
    if (screenEventProblems(drawing.catalog, drawing.tree, message, origin.tree).length) return;
    const own = ++revision.current;
    pending.current = own;
    showTab(tab);
    setChosen({ tab, origin });
    void send(message, origin).then(() => {
      if (pending.current !== own) return;
      pending.current = null;
      setChosen(null);
    });
  };
  // Kept parts also keep their last tree's event handlers while their tab's page is omitted.
  const appParts = useMemo(() => {
    const found = new Map<string, { node: ComposedNode; pen: Pen }>();
    for (const tab of tree.children) {
      const page = pages.get(tab.id);
      if (!page || (owners.has(page.node.id) && owners.get(page.node.id) !== tab.id)) continue;
      const heldPen: Pen = { drawing: drawnInTab(page.drawing, tab.id, owners), send, sendTyped: pen.sendTyped, close: pen.close, pendingClose: pen.pendingClose, screen, parts, showTab, room, trigger: pen.trigger, active: tab.id === current, tab: tab.id, owners };
      for (const node of keptNodes(page.node)) {
        if (!owners.has(node.id) || owners.get(node.id) === tab.id) found.set(node.id, { node, pen: { ...heldPen, active: heldPen.active === true && pageIsVisible(page.node, node.id, room) } });
      }
    }
    return found;
  }, [tree, pages, send, screen, parts, showTab, current, owners, room, pen.trigger, pen.close, pen.pendingClose, pen.sendTyped]);
  const navPage = pairedPlaces.find((place) => place.start === 0);
  return <div ref={root} data-slot="ouro-screen-tabs" data-keyboard={keyboard || undefined} style={foldTabs ? { "--ouro-tab-room": keyboard ? "0px" : "calc(var(--ouro-tab-bar-height,4rem) + 2rem)" } as React.CSSProperties : undefined} className={cn("min-w-0 [--ouro-tab-room:calc(var(--ouro-tab-bar-height,4rem)+1rem+max(1rem,env(safe-area-inset-bottom,0px)))] data-keyboard:[--ouro-tab-room:0px] md:[--ouro-tab-room:0px] [&_[data-slot=ouro-screen-page]]:min-h-[calc(100dvh-var(--ouro-tab-room))]", !paired && "md:ps-28")}>
    <div ref={columnSize} data-slot="ouro-screen-tab-column-measure" aria-hidden="true" className="pointer-events-none invisible absolute w-28" />
    {tree.children.map((tab) => {
      const cached = pages.get(tab.id);
      const page = cached && (!owners.has(cached.node.id) || owners.get(cached.node.id) === tab.id) ? cached : undefined;
      const shown = page && pageWithoutMovedNodes(page.node, tab.id, owners);
      return <TabPageHost key={tab.id} tab={tab.id} active={tab.id === current} page={shown}>
        {page && shown ? draw(shown, { ...pen, room, drawing: drawnInTab(page.drawing, tab.id, owners), active: tab.id === current, tab: tab.id, owners }) : tab.id === current && <EmptyTab label={(tree.props.loadingLabel ?? "Loading") as string} />}
        {live && page && shown && <SheetsDrawing tree={shown} pen={{ ...pen, room, drawing: drawnInTab(page.drawing, tab.id, owners), active: tab.id === current, tab: tab.id, owners }} />}
      </TabPageHost>;
    })}
    <nav aria-label={tree.props.label as string} hidden={keyboard} data-slot="ouro-screen-tab-nav" className="box-border h-(--ouro-tab-room)">
      <div data-slot="ouro-screen-tab-bar" style={foldTabs && navPage ? { insetInlineStart: navPage.start + 8, insetInlineEnd: pen.room.width - navPage.start - navPage.width + 8, top: "auto", bottom: pen.room.height - navPage.top - navPage.height + 16, width: "auto", maxWidth: "32rem", flexDirection: "row", borderRadius: "var(--radius-ouro-xl)" } : undefined} className="fixed inset-x-2 bottom-[max(1rem,env(safe-area-inset-bottom,0px))] z-(--ouro-layer) mx-auto box-border flex min-h-16 items-stretch rounded-full border border-solid border-border bg-popover/80 p-2 text-muted-foreground shadow-(--shadow-lg) backdrop-blur-xl supports-[not(backdrop-filter:blur(1px))]:bg-popover [@media(prefers-reduced-transparency:reduce)]:bg-popover [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none [@media(prefers-contrast:more)]:bg-popover md:inset-x-auto md:start-2 md:top-2 md:bottom-auto md:w-24 md:flex-col md:rounded-ouro-xl md:[--corner-shape:var(--ouro-corner-shape)] md:[corner-shape:var(--ouro-corner-shape)] [--ouro-fr:var(--radius-ouro-xl)] [--ouro-fi:calc(var(--spacing)*2+1px)]">
        {tree.children.map((tab) => <ScreenTab key={tab.id} node={tab} current={tab.id === current} onSelect={(event) => choose(tab.id, event)} />)}
      </div>
    </nav>
    {live && appParts.size > 0 && <div hidden>
      <PlaceParts screen={screen} parts={parts} />
      {[...appParts.values()].map(({ node, pen: heldPen }) => <KeptPart key={node.id} id={node.id} parts={parts}><TabPart active={heldPen.tab === current}><Activity mode={heldPen.active ? "visible" : "hidden"}>{drawPart(node, heldPen)}</Activity></TabPart></KeptPart>)}
    </div>}
  </div>;
}

function TabPart({ active, children }: { active: boolean; children: ReactNode }): JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const focused = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!active) return;
    const screen = root.current!.closest<HTMLElement>('[data-ouro="ouro-screen"]')!;
    return () => {
      if (!focused.current || (!nothingFocused() && document.activeElement !== focused.current)) return;
      screen.querySelector<HTMLElement>('[data-tab][aria-current="page"]')?.focus({ preventScroll: true });
    };
  }, [active]);
  return <div ref={root} data-slot="ouro-screen-tab-part" className="contents" onFocusCapture={(event) => { focused.current = event.target; }}>
    <Activity mode={active ? "visible" : "hidden"}>{children}</Activity>
  </div>;
}

function EmptyTab({ label }: { label: string }): JSX.Element {
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLoading(true), 1000);
    return () => clearTimeout(timer);
  }, []);
  return <div data-slot="ouro-screen-tab-empty" className="grid min-h-dvh place-items-center bg-background text-foreground">
    {loading && <Spinner label={label} />}
  </div>;
}

class TabPageHost extends Component<{ tab: string; active: boolean; page: ComposedNode | undefined; children: ReactNode }> {
  private readonly root = createRef<HTMLDivElement>();
  private offset = { left: 0, top: 0 };
  private rows: ReturnType<typeof readPlace> = null;

  override getSnapshotBeforeUpdate(previous: Readonly<typeof this.props>): { focused: boolean; rows: ReturnType<typeof readPlace> } | null {
    if (!previous.active) return null;
    this.offset = { left: window.scrollX, top: window.scrollY };
    this.rows = readPlace(this.root.current!, previous.page, previous.page);
    return { focused: this.root.current!.contains(document.activeElement), rows: readPlace(this.root.current!, previous.page, this.props.page) };
  }

  override componentDidUpdate(previous: Readonly<typeof this.props>, _: unknown, snapshot: ReturnType<TabPageHost["getSnapshotBeforeUpdate"]>): void {
    if (this.props.active) {
      if (!previous.active) {
        window.scrollTo({ ...this.offset, behavior: "instant" });
        if (this.rows && this.props.page) keepPlace(this.root.current!, this.props.page, this.rows);
      } else if (snapshot?.rows && this.props.page) keepPlace(this.root.current!, this.props.page, snapshot.rows);
    } else if (snapshot?.focused) {
      this.root.current!.parentElement!.querySelector<HTMLElement>('[data-tab][aria-current="page"]')!.focus({ preventScroll: true });
    }
  }

  override render(): JSX.Element {
    return <div ref={this.root} data-slot="ouro-screen-tab-page" data-tab-page={this.props.tab} hidden={!this.props.active}>{this.props.children}</div>;
  }
}

// Stryker disable next-line ArrowFunction: React takes no cleanup as well as one that does nothing.
const neverChanges = () => () => {};

/** False on the server and while React hydrates its HTML, also in a boundary that hydrates later. */
const useLive = () => useSyncExternalStore(
  neverChanges,
  () => true,
  // Stryker disable next-line ArrowFunction: undefined counts as false too.
  () => false,
);

/** Stateful parts, a parent before the ones inside it, within their sheet owner. */
const keptNodes = (node: ComposedNode): ComposedNode[] => node.component === "Screen.Sheet" ? [] : [...(node.component.startsWith("App.") || node.component === "Screen.ReactionRing" ? [node] : []), ...node.children.flatMap(keptNodes)];

/** The nearest sheets only: descendants are drawn inside their actual modal owner. */
function sheetNodes(node: ComposedNode, room: PagesRoom): ComposedNode[] {
  if (node.component === "Screen.Sheet") return [node];
  return node.children.filter((child) => node.component !== "Screen.TwoPages" || placesFor(node, room).some((place) => place.page === child.id)).flatMap((child) => sheetNodes(child, room));
}

function SheetsDrawing({ tree, pen }: { tree: ComposedNode; pen: Pen }): ReactNode {
  const there = sheetNodes(tree, pen.room);
  const [seen, setSeen] = useState<{ tree: ComposedNode | null; sheets: ComposedNode[] }>({ tree: null, sheets: [] });
  const leaving = seen.sheets.filter(({ id }) => !holds(tree, id));
  if (seen.tree !== tree) setSeen({ tree, sheets: [...there, ...leaving] });
  const last = leaving.flatMap((node) => withoutNodes(node, ({ id, component }) => holds(tree, id) || component.startsWith("App.") && !pen.drawing.parts[component]) ?? []);
  return [...there, ...last].map((node) => {
    const footerIds = (node.props.footer ?? []) as string[];
    const footer = footerIds.flatMap((id) => node.children.find((child) => child.id === id) ?? []);
    const content = node.children.filter((child) => !footer.includes(child));
    const ownPen = { ...pen, sheet: true, globalCovers: false };
    const parts = node.children.flatMap(keptNodes);
    return <ScreenSheet key={node.id} node={node} there={there.includes(node)} active={pen.active !== false} pendingClose={pen.pendingClose.has(node.id)} trigger={pen.trigger}
      onClose={() => pen.close(node.id, pen.drawing)}
      onGone={() => setSeen((now) => ({ ...now, sheets: now.sheets.filter((sheet) => sheet.id !== node.id) }))}
      footer={footer.length ? footer.map((child) => draw(child, ownPen)) : undefined}>
      <Stack className={columnClass}>{content.map((child) => draw(child, ownPen))}</Stack>
      {parts.length > 0 && <div hidden><PlaceParts screen={pen.screen} parts={pen.parts} />{parts.map((child) => <KeptPart key={child.id} id={child.id} parts={pen.parts}>{drawPart(child, ownPen)}</KeptPart>)}</div>}
      <SheetsDrawing tree={{ ...node, component: "Stack" }} pen={ownPen} />
    </ScreenSheet>;
  });
}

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
    this.props.parts.own.lists++;
    this.place();
  }

  override componentWillUnmount(): void {
    document.removeEventListener("selectionchange", this.noteSelection);
    if (--this.props.parts.own.lists !== 0) return;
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
  return <ScreenPage props={p} label={label} active={pen.active} contained={pen.contained} main={pen.main} buttonRef={keepFocus} onRefresh={(origin) => pen.send({ id, event: "refresh", origin }, pen.drawing)} footer={footer.length > 0 && footer.map(show)}>{rest.map(show)}</ScreenPage>;
}

class TwoPagesHost extends Component<{ node: ComposedNode; pen: Pen }> {
  private readonly root = createRef<HTMLDivElement>();
  private readonly scrolls = new Map<Element, Offset>();
  private focused: HTMLElement | null = null;
  private fallback: HTMLElement | null = null;

  override getSnapshotBeforeUpdate(): HTMLElement | null {
    const root = this.root.current!;
    for (const pane of root.querySelectorAll<HTMLElement>("[data-two-page]")) {
      if (pane.hidden || !isDrawn(pane)) continue;
      for (const element of [pane, ...pane.querySelectorAll("*")]) {
        const saved = this.scrolls.get(element);
        if (saved?.restored && !chosePlace(element, saved)) continue;
        this.scrolls.set(element, { left: element.scrollLeft, top: element.scrollTop });
      }
    }
    return root.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
  }

  override componentDidUpdate(_: unknown, __: unknown, focused: HTMLElement | null): void {
    const root = this.root.current!;
    for (const [element, offset] of this.scrolls) {
      if (isDrawn(element)) {
        element.scrollTo({ left: offset.left, top: offset.top, behavior: "instant" });
        offset.restored = { left: element.scrollLeft, top: element.scrollTop };
        if (element.scrollLeft === offset.left && element.scrollTop === offset.top) this.scrolls.delete(element);
      }
      if (!root.contains(element)) this.scrolls.delete(element);
    }
    if (this.props.pen.active === false) return;
    if (this.focused && isDrawn(this.focused)) {
      if (document.activeElement === this.fallback || nothingFocused()) focusAgain(this.focused);
      this.focused = this.fallback = null;
    }
    if (!focused || focused === this.fallback) return;
    if (isDrawn(focused)) {
      if (nothingFocused()) focusAgain(focused);
      return;
    }
    this.focused = focused;
    this.fallback = root.querySelector<HTMLElement>('[data-two-page]:not([hidden]) [data-slot="ouro-screen-page-title"]')
      ?? root.querySelector<HTMLElement>('[data-two-page]:not([hidden]) [data-slot="ouro-screen-page"]');
    if (this.fallback) {
      this.fallback.tabIndex = -1;
      this.fallback.focus({ preventScroll: true });
    }
  }

  override render(): JSX.Element {
    const { node, pen } = this.props;
    const places = placesFor(node, pen.room);
    const main = node.props.main as string;
    const ordered = [...node.children].sort((a, b) => a.id === main ? -1 : b.id === main ? 1 : 0);
    const foldedTabs = !!pen.room.tabs && places.some((place) => place.start < pen.room.tabs!);
    const covers = allNodes(withoutNodes(node, (child) => child.component === "Screen.Sheet")!).filter((child) => pen.drawing.catalog.components[child.component]?.covers);
    const topCover = canonicalCover(node, pen.drawing.catalog);
    return <div ref={this.root} data-slot="ouro-screen-two-pages" role="group" className="relative bg-background text-foreground" style={{ height: pen.room.height }}>
      {ordered.map((page) => {
        const place = places.find((place) => place.page === page.id);
        const edge = places.length === 2 && place && place.start > 0 && !pen.room.fold;
        const navigation = !!pen.tab && (!pen.room.tabs || foldedTabs && place?.start === 0);
        return <div key={page.id} data-slot="ouro-screen-pane" data-two-page={page.id} hidden={!place} inert={!place || pen.active === false} data-ouro-allow={edge ? "pane-edge" : pen.room.fold ? "cut-off-edge" : undefined} data-ouro-allow-why={edge ? "Core's two-pages.spec.json requires an edge in the border token between two equal pages." : pen.room.fold ? "Core's two-pages.spec.json requires the background token across the reserved fold gap; the native page scroller ends at that physical boundary." : undefined} className={cn("absolute box-border overflow-y-auto overscroll-contain [overflow-anchor:none] [scrollbar-gutter:stable] [&_[data-slot=ouro-screen-page]]:min-h-full", !navigation && "[--ouro-tab-room:0px]")} style={place && { insetInlineStart: place.start, top: place.top, width: place.width, height: place.height, borderInlineStart: edge ? "1px solid var(--border)" : undefined, paddingBottom: navigation ? "var(--ouro-tab-room,6rem)" : undefined }}>
          {draw(page, { ...pen, globalCovers: true, contained: true, main: page.id === main, active: pen.active !== false && !!place })}
        </div>;
      })}
      {/* Covers follow the raw tree's order, not the pages' reading order, and remain window-global when a pane hides. */}
      {covers.filter((child) => child.component === "Screen.ConfirmDialog").map((child) => draw(child, { ...pen, globalCovers: false, active: pen.active !== false && child.id === topCover?.id }))}
    </div>;
  }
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
  const childPen = { ...pen, globalCovers: !pen.sheet && (pen.globalCovers || coversLiftedFor(pen.drawing.tree, node.id)) };
  return <Part node={node} emit={(event, value, origin) => void pen.send({ id: node.id, event, ...(value === undefined ? {} : { value }), ...(origin === undefined ? {} : { origin }) }, pen.drawing)}>{node.children.map((child) => draw(child, childPen))}</Part>;
}

const holdsNothing = (node: ComposedNode): boolean => node.component === "Screen.Centered" && node.children.every(holdsNothing);

/** `centered` is for a centred group's own children: what is inside them stays as it was. */
function draw(node: ComposedNode, pen: Pen, centered = false): ReactNode {
  if (pen.tab && pen.owners?.has(node.id) && pen.owners.get(node.id) !== pen.tab) return null;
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
    case "Screen.TwoPages":
      return <TwoPagesHost key={key} node={node} pen={pen} />;
    case "Screen.Toast":
    case "Screen.Sheet":
      return null;
    case "Screen.ConfirmDialog":
      return pen.globalCovers ? null : <ScreenConfirmDialog key={key} node={node} trigger={pen.trigger} active={pen.active !== false && canonicalCover(pen.drawing.tree, pen.drawing.catalog)?.id === node.id} onEvent={(event, origin) => pen.send({ id: node.id, event, ...(origin && { origin }) }, pen.drawing)} />;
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
