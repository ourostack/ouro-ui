/** A box in CSS pixels, as `getBoundingClientRect()` reads it. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One element's box change between two frames with no input. */
export interface Move {
  element: string;
  /** The sampled frame the change showed in, counted from the first after the page settled. */
  frame: number;
  /** Milliseconds from the first sampled frame. */
  atMs: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

/** A box that changes by this many CSS pixels or more between two frames has moved: less is the engine's rounding. */
export const THRESHOLD = 0.5;

/** How a box changed from `before` to `after`, or `undefined` when it held within THRESHOLD on every side. */
export function delta(before: Box, after: Box): Pick<Move, "dx" | "dy" | "dw" | "dh"> | undefined {
  const change = { dx: after.x - before.x, dy: after.y - before.y, dw: after.width - before.width, dh: after.height - before.height };
  return Object.values(change).some((value) => Math.abs(value) >= THRESHOLD) ? change : undefined;
}

/** Compares two frames' boxes by element, named by `name`: an element in only one of them has appeared or gone, which is not a move. */
export function moves<K>(before: Map<K, Box>, after: Map<K, Box>, frame: number, atMs: number, name: (element: K) => string): Move[] {
  const found: Move[] = [];
  for (const [element, box] of after) {
    const was = before.get(element);
    const change = was && delta(was, box);
    if (change) found.push({ element: name(element), frame, atMs, ...change });
  }
  return found;
}
