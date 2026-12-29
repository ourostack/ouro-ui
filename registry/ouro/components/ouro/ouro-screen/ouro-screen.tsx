"use client";

import { Component, Fragment, createRef, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type JSX, type ReactNode } from "react";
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
  /** The validated, unmodified node. Put `data-ouro-screen-node={node.id}` on its focusable control to restore focus if it moves to another parent. */
  node: ComposedNode;
  /** Its already drawn children. */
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

class ScreenRoot extends Component<{ className?: string | undefined; children: ReactNode }> {
  private root = createRef<HTMLDivElement>();

  override getSnapshotBeforeUpdate(): { id: string; element: Element } | null {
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
  return <ScreenRoot className={className}>{drawing && <ScreenDrawing drawing={drawing} send={send} />}</ScreenRoot>;
}

function ScreenDrawing({ drawing, send }: { drawing: Drawing; send: (event: ScreenEventMessage, drawn: Drawing) => void }): ReactNode {
  return draw(drawing.tree, drawing, send);
}

function draw(node: ComposedNode, drawing: Drawing, send: (event: ScreenEventMessage, drawn: Drawing) => void): ReactNode {
  const p = node.props;
  const label = typeof p["@label"] === "string" ? p["@label"] : undefined;
  const children = () => node.children.map((child) => draw(child, drawing, send));
  const key = node.id;
  switch (node.component) {
    case "Card": {
      const [first, ...rest] = node.children;
      const media = first?.component === "Image" ? draw(first, drawing, send) : undefined;
      return <Card key={key} aria-label={label} media={media}><Stack gap="md">{(media ? rest : node.children).map((child) => draw(child, drawing, send))}</Stack></Card>;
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
      return <Button key={key} data-ouro-control="ouro-screen" data-ouro-part="button" data-ouro-screen-node={node.id} aria-label={label} tone={p.tone as ButtonProps["tone"]} variant={p.variant as ButtonProps["variant"]} size={p.size as ButtonProps["size"]} disabled={p.disabled === true} loading={p.busy === true} onClick={(event) => send({ id: node.id, event: "press", origin: pressOrigin(event) }, drawing)}>{p.label as string}</Button>;
    default: {
      const Part = drawing.parts[node.component]!;
      return <Fragment key={key}><Part node={node} emit={(event, value, origin) => send({ id: node.id, event, ...(value === undefined ? {} : { value }), ...(origin === undefined ? {} : { origin }) }, drawing)}>{children()}</Part></Fragment>;
    }
  }
}
