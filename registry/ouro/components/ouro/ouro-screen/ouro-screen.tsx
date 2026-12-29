"use client";

import { Component, createRef, useEffect, useId, useInsertionEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type JSX, type ReactNode } from "react";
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
   * it does not read React context this part provides or reach this part's React event handlers, and it stays
   * mounted while this part leaves `children` out. Pass what it needs in the tree, or listen with `addEventListener`.
   * Each one sits in two `display: contents` divs, so a list of parts takes `role="list"` and `role="listitem"`, not `ul` and `li`.
   */
  children: ReactNode;
  /** Send this node's declared event; core checks it before the app hears it. */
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
   * The answer is checked before the next queued event. If another tree committed while an answer was pending,
   * events wait for the answer to commit; a different subsequent tree fails closed until another tree commits.
   * Publish the returned tree even when using a transition or an external store: otherwise the queue may wait.
   * @claim "Handles each accepted event, in order." registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > waits for an answer before checking the next event)
   * @claim "Publish and return the newest raw tree, even when unchanged." registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > checks a second press against the async answer without waiting for React to commit)
   */
  onEvent: (event: ScreenEventMessage) => ComposedNode | Promise<ComposedNode>;
  /** Receives tree or missing-renderer problems after a rejected tree commits. */
  onProblems: (problems: TreeProblem[]) => void;
  /** Receives an error thrown or rejected by `onEvent`. Events stop until a new tree commits. */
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

/** Where a person was in the parts of a screen, read before React changes the page. */
interface Place {
  focus: { element: HTMLElement; restoreSelection: () => void } | null;
  scrolls: { element: Element; left: number; top: number }[];
}

/** One screen's parts: each part's own element by node id, and the place to put back once they have moved. */
interface Parts {
  hosts: Map<string, HTMLElement>;
  place: Place | null;
}

const layout = (node: ComposedNode): unknown[] => [node.id, node.component, node.children.map(layout)];

function selectionRestorer(element: HTMLElement): () => void {
  if ("selectionStart" in element) {
    const field = element as HTMLInputElement;
    const { selectionStart, selectionEnd, selectionDirection } = field;
    // Null in an input that has no text selection, such as a number, where setting one throws.
    return () => { if (selectionStart !== null) field.setSelectionRange(selectionStart, selectionEnd, selectionDirection!); };
  }
  const selection = document.getSelection()!;
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
  return () => { if (anchorNode && element.contains(anchorNode)) selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode!, focusOffset); };
}

function readPlace(hosts: Iterable<HTMLElement>): Place {
  const place: Place = { focus: null, scrolls: [] };
  const active = document.activeElement;
  for (const host of hosts) {
    if (host.contains(active)) place.focus = { element: active as HTMLElement, restoreSelection: selectionRestorer(active as HTMLElement) };
    for (const element of host.querySelectorAll("*")) {
      if (element.scrollTop !== 0 || element.scrollLeft !== 0) place.scrolls.push({ element, left: element.scrollLeft, top: element.scrollTop });
    }
  }
  return place;
}

function restorePlace({ focus, scrolls }: Place): void {
  for (const { element, left, top } of scrolls) element.scrollTo({ left, top, behavior: "instant" });
  if (!focus || (document.activeElement && document.activeElement !== document.body)) return;
  focus.element.focus({ preventScroll: true });
  focus.restoreSelection();
}

class ScreenRoot extends Component<{ className?: string | undefined; tree: ComposedNode | undefined; parts: Parts; children: ReactNode }> {
  private root = createRef<HTMLDivElement>();

  override getSnapshotBeforeUpdate({ tree: previous }: { tree: ComposedNode | undefined }): { id: string; element: Element } | null {
    const { tree, parts } = this.props;
    if (parts.hosts.size > 0 && JSON.stringify(layout(previous!)) !== JSON.stringify(layout(tree!))) parts.place = readPlace(parts.hosts.values());
    const active = document.activeElement;
    if (!active || !this.root.current?.contains(active)) return null;
    const id = active.getAttribute("data-ouro-screen-node");
    return id === null ? null : { id, element: active };
  }

  override componentDidUpdate(_props: unknown, _state: unknown, snapshot: { id: string; element: Element } | null): void {
    if (!snapshot || snapshot.element.isConnected || (document.activeElement && document.activeElement !== document.body)) return;
    const replacement = [...(this.root.current?.querySelectorAll<HTMLElement>("[data-ouro-screen-node]") ?? [])]
      .find((element) => element.getAttribute("data-ouro-screen-node") === snapshot.id);
    replacement?.focus();
  }

  override render(): ReactNode {
    return <div ref={this.root} data-ouro="ouro-screen" data-slot="ouro-screen" className={cn("min-w-0", this.props.className)}>{this.props.children}</div>;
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

function answerProblems({ catalog, parts }: Drawing, tree: ComposedNode): TreeProblem[] {
  const found = screenTreeProblems(catalog, tree);
  return found.length ? found : missingParts(tree, parts);
}

/**
 * Draws an app's own screen from core's validated screen tree. This API is a preview.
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
  const problems = useMemo(() => {
    const found = screenTreeProblems(catalog, tree);
    return found.length ? found : missingParts(tree, components);
  }, [catalog, tree, components]);
  const [held, setHeld] = useState<Drawing | null>(null);
  let drawing = held;
  if (!problems.length && (!held || held.source !== tree || held.catalogSource !== catalog || held.parts !== components)) {
    drawing = { source: tree, catalogSource: catalog, parts: components, tree: structuredClone(tree), catalog: structuredClone(catalog) };
    setHeld(drawing);
  }

  const waiting = useRef<{ source: ComposedNode | null; answer: ComposedNode; resolve: (matched: boolean) => void }[]>([]);

  // `raw` is the newest tree the app published or answered; a new catalog or components map never replaces it.
  const live = useRef<{ source: ComposedNode | null; drawing: Drawing | null; raw: ComposedNode | null; closed: boolean; valid: boolean; generation: number; invalidations: number; onEvent: OuroScreenProps["onEvent"]; onProblems: OuroScreenProps["onProblems"]; onError: OuroScreenProps["onError"]; mounted: boolean }>({ source: null, drawing: null, raw: null, closed: false, valid: false, generation: 0, invalidations: 0, onEvent, onProblems, onError, mounted: false });
  useLayoutEffect(() => {
    const previous = live.current;
    const valid = problems.length === 0;
    const published = tree !== previous.source;
    let raw = published ? null : previous.raw;
    if (valid && !raw) raw = drawing!.tree;
    let closed = !published && previous.closed;
    let rejected: TreeProblem[] = [];
    if (valid && !closed && drawing !== previous.drawing && raw !== drawing!.tree) {
      rejected = answerProblems(drawing!, raw!);
      closed = rejected.length > 0;
    }
    live.current = { source: tree, drawing, raw, closed, valid, generation: previous.generation + Number(published || valid !== previous.valid), invalidations: previous.invalidations + Number((previous.valid && !valid) || rejected.length > 0), onEvent, onProblems, onError, mounted: true };
    if (rejected.length) onProblems(rejected);
    waiting.current = waiting.current.filter((waiter) => {
      if (tree === waiter.source && valid && !closed) return true;
      waiter.resolve(tree === waiter.answer && valid && !closed);
      return false;
    });
  });
  useLayoutEffect(() => () => {
    live.current.mounted = false;
    waiting.current.splice(0).forEach((waiter) => waiter.resolve(false));
  }, []);
  useEffect(() => {
    if (problems.length) onProblems(problems);
  }, [problems, onProblems]);

  const queue = useRef<Promise<void>>(Promise.resolve());
  const send = (message: ScreenEventMessage, drawn: Drawing) => {
    const open = () => live.current.mounted && live.current.valid && !live.current.closed;
    if (!open()) return;
    const invalidations = live.current.invalidations;
    queue.current = queue.current.then(async () => {
      const { drawing: newest, raw, generation, onEvent: handle } = live.current;
      if (!open() || live.current.invalidations !== invalidations || screenEventProblems(newest!.catalog, raw!, message, drawn.tree).length) return;
      const stale = () => !live.current.mounted || live.current.closed || live.current.invalidations !== invalidations;
      try {
        const answer = await handle(message);
        const moved = () => live.current.generation !== generation && answer !== live.current.source;
        if (stale()) return;
        const problems = answerProblems(live.current.drawing!, answer);
        if (problems.length) {
          live.current.closed = true;
          live.current.onProblems(problems);
          return;
        }
        // A transition can commit after an urgent update; wait for its actual tree, not an unrelated commit.
        const needsPublication = moved();
        const matched = !needsPublication || await new Promise<boolean>((resolve) => {
          waiting.current.push({ source: live.current.source, answer, resolve });
        });
        if (stale()) return;
        if (!matched || (needsPublication && live.current.source !== answer)) {
          live.current.closed = true;
          live.current.invalidations++;
          live.current.onProblems([{ path: "", message: "The screen changed while the event was answered. Publish the newest tree before sending another event." }]);
          return;
        }
        const currentProblems = answerProblems(live.current.drawing!, answer);
        if (currentProblems.length) {
          live.current.closed = true;
          live.current.onProblems(currentProblems);
          return;
        }
        live.current.raw = structuredClone(answer);
      } catch (error) {
        if (stale()) return;
        live.current.closed = true;
        try {
          void Promise.resolve(live.current.onError?.(error)).catch(() => {});
        } catch {
          // A reporting callback cannot poison the queue after the app supplies a valid tree.
        }
      }
    });
  };
  const [parts] = useState<Parts>(() => ({ hosts: new Map(), place: null }));
  return <ScreenRoot className={className} tree={drawing?.tree} parts={parts}>{drawing && <ScreenDrawing drawing={drawing} send={send} parts={parts} />}</ScreenRoot>;
}

type Send = (event: ScreenEventMessage, drawn: Drawing) => void;

// React keeps a component's state only while its parent stays the same, and a screen's tree may give a part another
// parent. So the tree draws a slot where each `App.` part goes, and the parts themselves are one flat list, keyed by
// node id. Each part's element is moved into its slot before any part's layout effects run. React never adds, moves or
// removes that element itself: it only handles the hidden div the element started in. A portal for each part would
// keep the state too, but React would then tell handlers around the screen of one click once for every part around it.
function ScreenDrawing({ drawing, send, parts }: { drawing: Drawing; send: Send; parts: Parts }): ReactNode {
  const screen = useId();
  const live = useSyncExternalStore(neverChanges, () => true, () => false);
  const pen: Pen = { drawing, send, screen, parts };
  const drawn = appNodes(drawing.tree);
  return <>
    {draw(drawing.tree, pen)}
    {live && drawn.length > 0 && <div hidden>
      <PlaceParts screen={screen} parts={parts} />
      {drawn.map((node) => <KeptPart key={node.id} id={node.id} parts={parts}>{drawPart(node, pen)}</KeptPart>)}
    </div>}
  </>;
}

interface Pen { drawing: Drawing; send: Send; screen: string; parts: Parts }

const neverChanges = () => () => {};

/** The tree's `App.` nodes, each before the ones inside it. */
const appNodes = (node: ComposedNode): ComposedNode[] => [...(node.component.startsWith("App.") ? [node] : []), ...node.children.flatMap(appNodes)];

function fill(slot: Element, host: HTMLElement): void {
  if (host.parentNode !== slot) slot.replaceChildren(host);
}

/** First in the list of parts, so it moves every part to its slot before the parts' own layout effects run. */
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
      if (!parts.hosts.has(id)) parts.hosts.set(id, kept.firstElementChild as HTMLElement);
    }
    const slots = new Map<string, Element>();
    // A slot can be inside a part that is not in the page yet, so look in each part as well as in the screen.
    for (const within of [list.parentElement!, ...parts.hosts.values()]) {
      for (const slot of within.querySelectorAll("[data-ouro-screen-slot]")) slots.set(slot.getAttribute("data-ouro-screen-slot")!, slot);
    }
    for (const [id, host] of parts.hosts) {
      const slot = slots.get(screen + id);
      if (slot) fill(slot, host);
    }
    if (parts.place) restorePlace(parts.place);
    parts.place = null;
  }

  override render(): JSX.Element {
    return <div ref={this.marker} />;
  }
}

function KeptPart({ id, parts, children }: { id: string; parts: Parts; children: ReactNode }): JSX.Element {
  // An insertion effect, because a layout effect's cleanup also runs when a Suspense boundary only hides the screen.
  useInsertionEffect(() => () => { parts.hosts.delete(id); }, [id, parts]);
  return <div data-ouro-screen-part={id}><div className="contents">{children}</div></div>;
}

// One object for good: React would empty the slot again if it were given another.
const keptByScreen = { __html: "" };

function Slot({ id, screen, parts, children }: { id: string; screen: string; parts: Parts; children: () => ReactNode }): JSX.Element {
  const slot = useRef<HTMLDivElement>(null);
  // A parent part can take its children away and draw them again without the screen drawing.
  useLayoutEffect(() => {
    const host = parts.hosts.get(id);
    if (host) fill(slot.current!, host);
  });
  /* istanbul ignore next @preserve -- the server has no document; the Next install test reads this HTML */
  if (typeof document === "undefined") return <div data-ouro-screen-slot={screen + id} className="contents"><div className="contents">{children()}</div></div>;
  // The server's HTML for the part stays in the slot while React hydrates, until the part takes its place.
  return <div ref={slot} data-ouro-screen-slot={screen + id} className="contents" suppressHydrationWarning dangerouslySetInnerHTML={keptByScreen} />;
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
      return <Button key={key} data-ouro-control="ouro-screen" data-ouro-part="button" data-ouro-screen-node={node.id} aria-label={label} tone={p.tone as ButtonProps["tone"]} variant={p.variant as ButtonProps["variant"]} size={p.size as ButtonProps["size"]} disabled={p.disabled === true} loading={p.busy === true} onClick={(event) => pen.send({ id: node.id, event: "press", origin: pressOrigin(event) }, pen.drawing)}>{p.label as string}</Button>;
    default:
      return <Slot key={key} id={node.id} screen={pen.screen} parts={pen.parts}>{() => drawPart(node, pen)}</Slot>;
  }
}
