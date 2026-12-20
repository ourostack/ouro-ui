import type { Box } from "./transition-check.ts";

type Maybe<T> = T | "unavailable";
export interface Shift {
  y: number;
  reshaped: boolean;
}
interface Side<N> {
  boxes: Map<N, Box>;
  scroll: Map<N | Window, [number, number]>;
  transformers: Map<N, Set<string>>;
  transforming: Set<N>;
  shifts: Map<N, Shift>;
}
/** How to walk from one node to its neighbours, and how to name one without its path. */
export interface Links<N> {
  parent(node: N): N | null;
  previous(node: N): N | null;
  id(node: N): string;
}

export interface Neighbour {
  id: string;
  before: Maybe<Box>;
  after: Maybe<Box>;
  dx: Maybe<number>;
  dy: Maybe<number>;
}

/** What surrounded a boot finding, read from the two samples that were already taken. `relation` says the parent and sibling are the DOM's now, not at the earlier sample. Ids are opaque and shared across a run's findings, so a common parent shows as the same id. */
export interface MoveContext {
  relation: "current-dom";
  parent: Maybe<Neighbour>;
  precedingSibling: Maybe<Neighbour>;
  /** The element's sampled residual translation (`shifts`), which accumulates its ancestors' translations and which no transform animation announces. */
  shift: { before: Maybe<Shift>; after: Maybe<Shift> };
  /** Ancestors, including the element, whose scroll was not zero in either sample; an empty list means none was sampled non-zero. */
  scroll: { id: string; before: Maybe<[number, number]>; after: Maybe<[number, number]> }[];
  /** Ancestors, including the element, a transform animation was on or about to start on in either sample, or that carried data-starting-style. */
  transform: { id: string; before: boolean; after: boolean }[];
}

export const CONTEXT_ENTRIES = 3;
/** Findings that keep a context: per comparison, and per run. */
export const CONTEXT_PER_COMPARISON = 3;
export const CONTEXT_PER_RUN = 8;

/** Reads only the two snapshots and the DOM's links; it measures and styles nothing. */
export function moveContext<N>(element: N, was: Side<N>, is: Side<N>, links: Links<N>): MoveContext {
  const neighbour = (node: N | null): Maybe<Neighbour> => {
    if (!node) return "unavailable";
    const [before, after] = [was.boxes.get(node), is.boxes.get(node)];
    return {
      id: links.id(node),
      before: before ?? "unavailable",
      after: after ?? "unavailable",
      dx: before && after ? after.x - before.x : "unavailable",
      dy: before && after ? after.y - before.y : "unavailable",
    };
  };
  const chain: N[] = [];
  for (let node: N | null = element; node; node = links.parent(node)) chain.push(node);
  const scroll = chain
    .filter((node) => was.scroll.has(node) || is.scroll.has(node))
    .slice(0, CONTEXT_ENTRIES)
    .map((node) => ({ id: links.id(node), before: was.scroll.get(node) ?? ("unavailable" as const), after: is.scroll.get(node) ?? ("unavailable" as const) }));
  const marked = (side: Side<N>, node: N) => side.transformers.has(node) || side.transforming.has(node);
  const transform = chain
    .filter((node) => marked(was, node) || marked(is, node))
    .slice(0, CONTEXT_ENTRIES)
    .map((node) => ({ id: links.id(node), before: marked(was, node), after: marked(is, node) }));
  return {
    relation: "current-dom",
    parent: neighbour(links.parent(element)),
    precedingSibling: neighbour(links.previous(element)),
    shift: { before: was.shifts.get(element) ?? "unavailable", after: is.shifts.get(element) ?? "unavailable" },
    scroll,
    transform,
  };
}

/** Keeps the largest finding per slot. A context is built only for a finding that wins and fits the run's bound, and a loser takes its context with it. */
export function keepWinner<F extends { valuePx: number; context?: MoveContext }>(
  slots: Map<string, F>,
  key: string,
  finding: F,
  build: (() => MoveContext | undefined) | undefined,
  run: { kept: number },
  limit: number,
): void {
  const old = slots.get(key);
  if (old !== undefined && !(finding.valuePx > old.valuePx)) return;
  const dropped = old?.context ? 1 : 0;
  const made = build && run.kept - dropped < limit ? build() : undefined;
  run.kept += (made ? 1 : 0) - dropped;
  slots.set(key, made ? { ...finding, context: made } : finding);
}

/** Hands out at most `limit` context builders per comparison; each one handed out counts when it runs. */
export function comparisonBuilder(
  build: () => MoveContext,
  here: { made: number },
  limit: number,
): (() => MoveContext) | undefined {
  if (here.made >= limit) return undefined;
  return () => (here.made++, build());
}
