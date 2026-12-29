"use client";

import { Component, createRef, useCallback, useEffect, useId, useInsertionEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type JSX, type ReactNode } from "react";
import { Alert } from "@/registry/ouro/components/ouro/alert/alert";
import { AspectRatio } from "@/registry/ouro/components/ouro/aspect-ratio/aspect-ratio";
import { Badge } from "@/registry/ouro/components/ouro/badge/badge";
import { Button, type ButtonProps } from "@/registry/ouro/components/ouro/button/button";
import { Card } from "@/registry/ouro/components/ouro/card/card";
import { DescriptionList } from "@/registry/ouro/components/ouro/description-list/description-list";
import { Separator } from "@/registry/ouro/components/ouro/separator/separator";
import { Row } from "@/registry/ouro/components/ouro/stack/row";
import { Stack, type LayoutGap } from "@/registry/ouro/components/ouro/stack/stack";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";
import { Text } from "@/registry/ouro/components/ouro/text/text";
import { screenEventProblems, screenTreeProblems, type ComposedNode, type ScreenCatalog, type ScreenEventMessage, type TreeProblem } from "@/registry/ouro/lib/ouro/a2ui-core";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { handOffFocus } from "@/registry/ouro/lib/ouro/focus-handoff";
import { pressOrigin } from "@/registry/ouro/lib/ouro/press-origin";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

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
   * Moving a part takes its element out of the page and puts it back, so a frame in it loads again and a video pauses.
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
   * The next event waits for the answer, then is checked against the newest good tree: the answer, or a tree published after it.
   * An answer with problems, a rejected promise and a published tree with problems leave the last good tree in use, and the events after them still arrive.
   * @claim "Handles each accepted event, in order." registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > waits for an answer before checking the next event)
   * @claim "Publish and return the newest raw tree, even when unchanged." registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > checks a second press against the async answer without waiting for React to commit)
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
const aspects: Record<string, number> = { landscape: 4 / 3, square: 1, portrait: 3 / 4, wide: 16 / 9 };
const noParts: Readonly<Record<string, ComponentType<OuroScreenPartProps>>> = {};
const builtins = new Set(["Card", "Stack", "Heading", "Text", "Image", "Badge", "List", "DescriptionList", "Separator", "Alert", "Screen.Button"]);

interface Drawing {
  source: ComposedNode;
  catalogSource: ScreenCatalog;
  parts: NonNullable<OuroScreenProps["components"]>;
  tree: ComposedNode;
  catalog: ScreenCatalog;
}

/** An app's part: its own element, and the scroll offsets to put back once it has moved. */
interface Kept {
  host: HTMLElement;
  scrolls: Map<Element, { left: number; top: number }>;
}

/** What one screen keeps by node id. `focus`, `selection` and `button` last for one commit. */
interface Parts {
  kept: Map<string, Kept>;
  focus: { element: HTMLElement; restoreSelection: () => void } | null;
  selection: [Node, number, Node, number] | null;
  button: string | null;
}

const layout = (node: ComposedNode): unknown[] => [node.id, node.component, node.children.map(layout)];

const nothingFocused = () => !document.activeElement || document.activeElement === document.body;

function forgetAfterCommit(parts: Parts): void {
  queueMicrotask(() => { parts.focus = parts.selection = parts.button = null; });
}

/** Reads where the person is in a part, while it is still in the page. */
function savePlace(parts: Parts, { host, scrolls }: Kept): void {
  const active = document.activeElement as HTMLInputElement | null;
  // A number in a field with a caret; null in an input that has none, such as a checkbox, where setting one throws.
  const { selectionStart, selectionEnd, selectionDirection } = active ?? {};
  const hasCaret = typeof selectionStart === "number";
  if (active && host.contains(active)) {
    parts.focus = { element: active, restoreSelection: () => { if (hasCaret) active.setSelectionRange(selectionStart, selectionEnd!, selectionDirection!); } };
  }
  const { anchorNode, anchorOffset, focusNode, focusOffset } = document.getSelection()!;
  // Setting the page's selection would take the caret out of a focused field.
  if (!hasCaret && (host.contains(anchorNode) || host.contains(focusNode))) parts.selection = [anchorNode!, anchorOffset, focusNode!, focusOffset];
  for (const element of host.querySelectorAll("*")) {
    if (element.scrollTop !== 0 || element.scrollLeft !== 0) scrolls.set(element, { left: element.scrollLeft, top: element.scrollTop });
    else if (isDrawn(element)) scrolls.delete(element);
  }
  forgetAfterCommit(parts);
}

const isDrawn = (element: Element) => element.getClientRects().length > 0;

const within = (node: Node, offset: number) => Math.min(offset, node.nodeType === Node.TEXT_NODE ? node.nodeValue!.length : node.childNodes.length);

function restorePlace(parts: Parts, { host, scrolls }: Kept): void {
  if (!host.isConnected) return;
  for (const [element, { left, top }] of scrolls) {
    // Hidden, so it cannot scroll yet.
    if (host.contains(element) && !isDrawn(element)) continue;
    scrolls.delete(element);
    // Only what the move reset: setting an offset stops a smooth scroll.
    if (element.scrollLeft !== left || element.scrollTop !== top) element.scrollTo({ left, top, behavior: "instant" });
  }
  if (parts.focus && host.contains(parts.focus.element) && nothingFocused()) {
    parts.focus.element.focus({ preventScroll: true });
    parts.focus.restoreSelection();
  }
  if (!parts.selection) return;
  const [anchor, anchorOffset, end, endOffset] = parts.selection;
  if (!anchor.isConnected || !end.isConnected) return;
  const place = [anchor, within(anchor, anchorOffset), end, within(end, endOffset)] as const;
  const selection = document.getSelection()!;
  const now = [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset];
  // Focusing an editable element puts the caret at its start, so the offsets count too.
  if (place.some((value, index) => value !== now[index])) selection.setBaseAndExtent(...place);
}

const controls = "a[href], button, input, select, textarea, [tabindex]";

/** Puts what a person typed, chose and focused in the server's HTML of a part into the part that takes its place. */
function carryOver(from: Element, to: Element, focused: Element | null): void {
  const before = [...from.querySelectorAll<HTMLInputElement>(controls)];
  const after = [...to.querySelectorAll<HTMLInputElement>(controls)];
  if (before.length !== after.length || before.some((old, index) => old.tagName !== after[index]!.tagName || old.type !== after[index]!.type)) return;
  before.forEach((old, index) => {
    const now = after[index]!;
    if (old.checked !== old.defaultChecked && old.checked !== now.checked) now.click();
    const chosen = old instanceof HTMLSelectElement && [...old.options].some((option) => option.selected !== option.defaultSelected);
    const typed = "defaultValue" in old && old.type !== "file" && old.value !== old.defaultValue;
    if ((chosen || typed) && old.value !== now.value) {
      // The prototype's setter, so React sees a change and calls the part's onChange.
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(now), "value")!.set!.call(now, old.value);
      now.dispatchEvent(new Event(chosen ? "change" : "input", { bubbles: true }));
    }
    if (old === focused && nothingFocused()) {
      now.focus({ preventScroll: true });
      if (typeof old.selectionStart === "number") now.setSelectionRange(old.selectionStart, old.selectionEnd);
    }
  });
}

class ScreenRoot extends Component<{ className?: string | undefined; tree: ComposedNode | undefined; parts: Parts; children: ReactNode }> {
  // React can move an element among its siblings without unmounting its slot, so read the places before it does.
  override getSnapshotBeforeUpdate({ tree: previous }: { tree: ComposedNode | undefined }): null {
    const { tree, parts } = this.props;
    if (parts.kept.size > 0 && JSON.stringify(layout(previous!)) !== JSON.stringify(layout(tree!))) parts.kept.forEach((kept) => savePlace(parts, kept));
    return null;
  }

  override componentDidUpdate(): void {}

  override render(): ReactNode {
    return <div data-ouro="ouro-screen" data-slot="ouro-screen" className={cn("min-w-0", this.props.className)}>{this.props.children}</div>;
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
 * @group Display
 * @example
 * <OuroScreen catalog={catalog} tree={tree} onEvent={handleEvent} onProblems={reportProblems} />
 */
export function OuroScreen({ catalog, tree, components = noParts, onEvent, onProblems, onError, className }: OuroScreenProps): JSX.Element {
  useAppearanceClassNameCheck("OuroScreen", className, process.env.NODE_ENV !== "production" ? "<OuroScreen className=\"max-w-md\" />" : "");
  useDevWarnings("OuroScreen", process.env.NODE_ENV !== "production" ? () => [] : undefined);
  const problems = useMemo(() => answerProblems({ catalog, parts: components }, tree), [catalog, tree, components]);
  const [held, setHeld] = useState<Drawing | null>(null);
  let drawing = held;
  if (!problems.length && (!held || held.source !== tree || held.catalogSource !== catalog || held.parts !== components)) {
    drawing = { source: tree, catalogSource: catalog, parts: components, tree: structuredClone(tree), catalog: structuredClone(catalog) };
    setHeld(drawing);
  }

  // `raw` is the newest good tree the app published or answered. It is what an event is checked against.
  const live = useRef<Live>({ source: null, drawing: null, raw: null, onEvent, onProblems, onError });
  const published = useRef(new WeakSet<ComposedNode>());
  const told = useRef<{ tree: ComposedNode; problems: string } | null>(null);
  const gone = useRef(false);
  const tell = useCallback((tree: ComposedNode, found: TreeProblem[]) => {
    told.current = { tree, problems: JSON.stringify(found) };
    live.current.onProblems(found);
  }, []);
  useLayoutEffect(() => {
    const previous = live.current;
    const next: Live = { source: tree, drawing, raw: previous.raw, onEvent, onProblems, onError };
    live.current = next;
    if (problems.length) return;
    published.current.add(tree);
    if (tree !== previous.source || drawing!.source !== previous.drawing?.source) {
      next.raw = drawing!.tree;
    } else if (drawing !== previous.drawing) {
      const found = answerProblems(drawing!, previous.raw!);
      if (!found.length) return;
      next.raw = drawing!.tree;
      tell(previous.raw!, found);
    }
  });
  // An insertion effect, because the others also clean up when a Suspense boundary only hides the screen.
  useInsertionEffect(() => {
    gone.current = false;
    return () => { gone.current = true; };
  }, []);
  useEffect(() => {
    if (!problems.length) told.current = null;
    else if (told.current?.tree !== tree || told.current.problems !== JSON.stringify(problems)) tell(tree, problems);
  }, [problems, tree, tell]);

  const queue = useRef<Promise<void>>(Promise.resolve());
  const send = (message: ScreenEventMessage, drawn: Drawing) => {
    queue.current = queue.current.then(async () => {
      const { drawing: newest, raw, onEvent: handle } = live.current;
      if (gone.current) return;
      try {
        if (screenEventProblems(newest!.catalog, raw!, message, drawn.tree).length) return;
        const answer = await handle(message);
        if (gone.current) return;
        const found = answerProblems(live.current.drawing!, answer);
        if (found.length) return tell(answer, found);
        // A handler that returns the tree it started from, after publishing another, has not answered with the newest one.
        if (live.current.drawing!.source === newest!.source || !published.current.has(answer)) live.current.raw = structuredClone(answer);
      } catch (error) {
        void reportFailure(error, live.current.onError);
      }
    });
  };
  const [parts] = useState<Parts>(() => ({ kept: new Map(), focus: null, selection: null, button: null }));
  return <ScreenRoot className={className} tree={drawing?.tree} parts={parts}>{drawing && <ScreenDrawing drawing={drawing} send={send} parts={parts} />}</ScreenRoot>;
}

interface Live extends Pick<OuroScreenProps, "onEvent" | "onProblems" | "onError"> {
  source: ComposedNode | null;
  drawing: Drawing | null;
  raw: ComposedNode | null;
}

async function reportFailure(error: unknown, onError: OuroScreenProps["onError"]): Promise<void> {
  try {
    if (!onError) reportError(error);
    else await onError(error);
  } catch (second) {
    reportError(second);
  }
}

type Send = (event: ScreenEventMessage, drawn: Drawing) => void;

// React keeps a component's state only while its parent stays the same, and a screen's tree may give a part another
// parent. So the tree draws a slot where each `App.` part goes, and the parts themselves are one flat list, keyed by
// node id. Each part's element is moved into its slot before any part's layout effects run. React never adds, moves or
// removes that element itself: it only handles the hidden div it started in. A portal for each part would
// keep the state too, but React would then tell handlers around the screen of one click once for every part around it.
function ScreenDrawing({ drawing, send, parts }: { drawing: Drawing; send: Send; parts: Parts }): ReactNode {
  const screen = useId();
  const live = useSyncExternalStore(neverChanges, () => true, () => false);
  const pen: Pen = { drawing, send, screen, parts, hydrating: !live };
  const drawn = appNodes(drawing.tree);
  return <>
    {draw(drawing.tree, pen)}
    {live && drawn.length > 0 && <div hidden>
      <PlaceParts screen={screen} parts={parts} />
      {drawn.map((node) => <KeptPart key={node.id} id={node.id} parts={parts}>{drawPart(node, pen)}</KeptPart>)}
    </div>}
  </>;
}

interface Pen { drawing: Drawing; send: Send; screen: string; parts: Parts; hydrating: boolean }

const neverChanges = () => () => {};

/** The tree's `App.` nodes, a parent before the ones inside it. */
const appNodes = (node: ComposedNode): ComposedNode[] => [...(node.component.startsWith("App.") ? [node] : []), ...node.children.flatMap(appNodes)];

function fill(slot: Element, parts: Parts, kept: Kept): void {
  if (kept.host.parentNode !== slot) {
    const server = slot.firstElementChild;
    const focused = document.activeElement;
    slot.replaceChildren(kept.host);
    if (server) queueMicrotask(() => carryOver(server, kept.host, focused));
  }
  restorePlace(parts, kept);
}

/** First in the list of parts, so it moves them to their slots before their own layout effects run. */
class PlaceParts extends Component<{ screen: string; parts: Parts }> {
  private readonly marker = createRef<HTMLDivElement>();

  override componentDidMount(): void {
    this.place();
  }

  override componentDidUpdate(): void {
    this.place();
  }

  private place(): void {
    const { screen, parts } = this.props;
    const list = this.marker.current!.parentElement!;
    for (const kept of list.querySelectorAll<HTMLElement>(":scope > [data-ouro-screen-part]")) {
      const id = kept.getAttribute("data-ouro-screen-part")!;
      if (!parts.kept.has(id)) parts.kept.set(id, { host: kept.firstElementChild as HTMLElement, scrolls: new Map() });
    }
    const slots = new Map<string, Element>();
    // A slot can be inside a part that is not in the page yet, so look in each part as well as in the screen.
    for (const root of [list.parentElement!, ...[...parts.kept.values()].map((kept) => kept.host)]) {
      for (const slot of root.querySelectorAll("[data-ouro-screen-slot]")) slots.set(slot.getAttribute("data-ouro-screen-slot")!, slot);
    }
    for (const [id, kept] of parts.kept) {
      const slot = slots.get(screen + id);
      if (slot) fill(slot, parts, kept);
    }
    // A part inside another is in the page only once the one around it is.
    parts.kept.forEach((kept) => restorePlace(parts, kept));
  }

  override render(): JSX.Element {
    return <div ref={this.marker} />;
  }
}

function KeptPart({ id, parts, children }: { id: string; parts: Parts; children: ReactNode }): JSX.Element {
  // An insertion effect, because a layout effect's cleanup also runs when a Suspense boundary only hides the screen.
  useInsertionEffect(() => () => { parts.kept.delete(id); }, [id, parts]);
  return <div data-ouro-screen-part={id}><div data-slot="ouro-screen-part" className="contents">{children}</div></div>;
}

// One object for good: React would empty the slot again if it were given another.
const keptByScreen = { __html: "" };

// A part can draw its children in a portal, outside the screen; focus then stays where they were.
const screenOf = (element: Element) => ({ within: element.closest('[data-ouro="ouro-screen"]') ?? element.parentElement });

function Slot({ id, pen: { screen, parts, hydrating }, children }: { id: string; pen: Pen; children: () => ReactNode }): JSX.Element {
  const [fromServer] = useState(hydrating);
  // The ref, because the slot can come and go without the screen drawing: a parent part may take its children away,
  // or change what it wraps them in. Its cleanup runs while the slot is still in the page.
  const place = useCallback((slot: HTMLDivElement) => {
    const kept = parts.kept.get(id);
    if (kept) fill(slot, parts, kept);
    return () => {
      const leaving = parts.kept.get(id);
      if (leaving) savePlace(parts, leaving);
      handOffFocus(slot, screenOf(slot));
    };
  }, [id, parts]);
  /* istanbul ignore next @preserve -- the server has no document (one that fakes it leaves the parts to the browser); the Next install test reads this HTML */
  if (typeof document === "undefined") return <div data-slot="ouro-screen-slot" data-ouro-screen-slot={screen + id} className="contents"><div data-slot="ouro-screen-part" className="contents">{children()}</div></div>;
  // The server's HTML for the part stays in the slot while React hydrates, until the part takes its place.
  return <div ref={place} data-slot="ouro-screen-slot" data-ouro-screen-slot={screen + id} className="contents" {...(fromServer && { suppressHydrationWarning: true, dangerouslySetInnerHTML: keptByScreen })} />;
}

/** Keeps focus by id: a button the tree moves is a new element, and one it removes hands focus to the control now in its place. */
function ScreenButton({ node: { id, props: p }, label, pen }: { node: ComposedNode; label: string | undefined; pen: Pen }): JSX.Element {
  const { parts } = pen;
  const keepFocus = useCallback((element: HTMLElement | null) => {
    // React calls a ref that returns a cleanup only with the element.
    const button = element!;
    if (parts.button === id && nothingFocused()) button.focus({ preventScroll: true });
    return () => {
      if (document.activeElement === button) loseButton(parts, id);
      handOffFocus(button, screenOf(button));
    };
  }, [id, parts]);
  return <Button ref={keepFocus} data-ouro-control="ouro-screen" data-ouro-part="button" data-ouro-screen-node={id} aria-label={label} tone={p.tone as ButtonProps["tone"]} variant={p.variant as ButtonProps["variant"]} size={p.size as ButtonProps["size"]} disabled={p.disabled === true} loading={p.busy === true} onClick={(event) => pen.send({ id, event: "press", origin: pressOrigin(event) }, pen.drawing)}>{p.label as string}</Button>;
}

function loseButton(parts: Parts, id: string): void {
  parts.button = id;
  forgetAfterCommit(parts);
}

function drawPart(node: ComposedNode, pen: Pen): ReactNode {
  const Part = pen.drawing.parts[node.component]!;
  return <Part node={node} emit={(event, value, origin) => pen.send({ id: node.id, event, ...(value === undefined ? {} : { value }), ...(origin === undefined ? {} : { origin }) }, pen.drawing)}>{node.children.map((child) => draw(child, pen))}</Part>;
}

function draw(node: ComposedNode, pen: Pen): ReactNode {
  const p = node.props;
  const label = typeof p["@label"] === "string" ? p["@label"] : undefined;
  const children = () => node.children.map((child) => draw(child, pen));
  const key = node.id;
  switch (node.component) {
    case "Card": {
      const [first, ...rest] = node.children;
      const media = first?.component === "Image" ? draw(first, pen) : undefined;
      return <Card key={key} aria-label={label} media={media}><Stack gap="md">{(media ? rest : node.children).map((child) => draw(child, pen))}</Stack></Card>;
    }
    case "Stack":
      return p.direction === "horizontal"
        ? <Row key={key} aria-label={label} wrap gap={gaps[String(p.gap ?? "medium")]}>{children()}</Row>
        : <Stack key={key} aria-label={label} gap={gaps[String(p.gap ?? "medium")]}>{children()}</Stack>;
    case "Heading":
      return <Heading key={key} data-slot="ouro-screen-heading" aria-label={label} level={(p.level ?? 2) as 1 | 2 | 3}>{p.text as string}</Heading>;
    case "Text":
      return <Text key={key} data-slot="ouro-screen-text" aria-label={label} tone={p.tone === "muted" ? "muted" : "default"}>{p.text as string}</Text>;
    case "Image":
      return <AspectRatio key={key} ratio={aspects[String(p.aspect ?? "landscape")]!}><img src={p.url as string} alt={label ?? p.description as string} /></AspectRatio>;
    case "Badge":
      return <Badge key={key} aria-label={label} tone={tones[String(p.tone ?? "neutral")]}>{p.text as string}</Badge>;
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
    default:
      return <Slot key={key} id={node.id} pen={pen}>{() => drawPart(node, pen)}</Slot>;
  }
}
