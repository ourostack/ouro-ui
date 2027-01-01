// A picture that hard cuts to another: one picture stands still in a place, and from one frame to the next another stands there
// and stays. Words, a selection, another tab or page and a page's own colours change at once, as they should; a picture that
// fades, slides or arrives over a blank place has its motion or needs none.

interface CutBox { left: number; top: number; right: number; bottom: number }
/** A picture as 32 by 32 dots of RGBA; null when its pixels cannot be read (another origin's image). */
type CutPrint = Uint8ClampedArray | null;
/** How light what is behind a drawing is: one tone, or one for each of its dots. */
type CutGround = number | Float32Array;
/** One picture an element shows; another source, drawing or background in the same element is another. */
interface CutLook {
  element: Element;
  kind: "image" | "canvas" | "svg" | "background";
  source: string;
  print: CutPrint;
  /** An SVG's shapes as they were read. */
  drawing?: CutDrawing | undefined;
  /** Its own width and height in pixels, to tell another size of a photo from another photo. */
  natural?: [number, number] | undefined;
  /** Since when it has stood, unmoved. */
  since: number;
  box: CutBox;
  whole: CutBox;
  /** How much of it shows: its opacity, less what solid pictures in front of it hide. */
  weight: number;
  /** The weight it has kept, and since when, to tell a part that is always translucent from one that fades. */
  level: number;
  levelSince: number;
  /** When it came and what it drew then, how many times it went on changing a little from then, how big the biggest of those changes was, and when it last changed. */
  came: number;
  arrived: CutPrint;
  drift: number;
  driftSize: number;
  stirred: number;
  /** The elements around it, kept for when it has left the page. */
  around: Element[];
}
interface CutShape { key: string; paint: string; tag: string }
interface CutDrawing { signature: string; shapes: CutShape[]; print: Uint8ClampedArray; /** What it draws with every part that blinks for ever showing. */ full: Uint8ClampedArray; top: (Element | undefined)[]; written: Map<Element, string> }
interface CutPlace extends CutBox { text: string; heading: boolean }
interface CutLeaving { look: CutLook; at: number; gap: number; standing: Map<CutLook, number>; places: CutPlace[] }
/** A look the place has shown since the cut: when it came, the longest it then stood with no frame to show it, how many frames in turn then showed it unchanged, how many came since that gap, how many frames after the cut it came, and how big a change it was from the one before. */
interface CutStep { look: CutLook; at: number; unseen: number; still: number; calm: number; frame: number; size: number }
interface CutCandidate {
  before: CutLook;
  at: number;
  /** The clock when it was found: a frame can carry an earlier time than the press that led to it. */
  seen: number;
  from: number;
  gap: number;
  /** The looks the place has shown since the cut, in turn. */
  steps: CutStep[];
  /** What stood before the cut, such as a layer of grain over the picture. */
  standing: Map<CutLook, number>;
  places: CutPlace[];
  excused: boolean;
  frames: number;
  /** Whether a press outlasted the wait, so it is not judged, only watched until the press ends. */
  long?: boolean;
}

/** The smallest side of a picture the measure judges; an icon or an avatar in a row is smaller. */
const CUT_SIDE = 80;
/** How much of a picture must change, in px². */
const CUT_AREA = 1600;
/** How long a picture stands before its change is a cut, and how long the next one must stand. */
const CUT_HELD_MS = 100;
/** How long the next picture has to go back, or to go on changing, before the change is judged. */
const CUT_SETTLE_MS = 600;
/** A gap between frames across which a short fade could have played unseen. */
const CUT_GAP_MS = 75;
/** The shortest animation that softens a change. */
const CUT_FADE_MS = 50;
/** How big a drawing's later changes are next to its first, at least, when it slides or turns. */
const CUT_SLIDES = 0.3;
/** How many times a picture's size the card it shares with its controls may be. */
const CUT_CARD = 16;
/** How much of the window a card may fill before it is taken for the page. */
const CUT_PAGE = 0.9;
/** How far a pointer moves before a press is a drag, in px. */
const CUT_DRAG = 6;
const CUT_GRID = 32;
/** Two boxes share a place when they overlap by this much of the larger. */
const CUT_SAME_PLACE = 0.6;
/** How many of a page's other places are compared to tell another page from a picture that changed. */
const CUT_PLACES = 60;
/** The outer part of a picture that a border or a ring may take, in px. */
const CUT_EDGE = 12;
/** The most time in a second that reading one drawing may take from the page. */
const CUT_COST_MS = 250;
/** How long a drawing too slow to read is left alone before it is tried again. */
const CUT_REST_MS = 5000;
/** The longest a press is waited for, since a key can come up where the page doesn't see it. */
const CUT_PRESS_MS = 4000;
const CUT_NAVIGATION = "nav, header, footer, aside, [role=navigation], [role=banner], [role=contentinfo], [role=complementary], [role=tablist], [role=menubar], [role=toolbar]";
const CUT_CHOSEN = ["aria-selected", "aria-checked", "aria-pressed", "aria-current", "data-checked", "data-unchecked", "data-selected", "data-pressed", "checked"];
const CUT_DRAWS = ["fillRect", "clearRect", "strokeRect", "fill", "stroke", "drawImage", "putImageData", "fillText", "strokeText", "reset"];
const CUT_SHAPES = "path, rect, circle, ellipse, line, polyline, polygon, use, image";

const cutArea = (box: CutBox) => Math.max(0, box.right - box.left) * Math.max(0, box.bottom - box.top);
const cutShared = (a: CutBox, b: CutBox) => cutArea({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
const cutSamePlace = (a: CutBox, b: CutBox) => cutShared(a, b) >= CUT_SAME_PLACE * Math.max(cutArea(a), cutArea(b), 1);
const cutUnmoved = (a: CutBox, b: CutBox) => Math.abs(a.left - b.left) <= 1 && Math.abs(a.top - b.top) <= 1 && Math.abs(a.right - b.right) <= 1 && Math.abs(a.bottom - b.bottom) <= 1;
const cutAround = (element: Element): Element[] => {
  const around: Element[] = [];
  for (let node: Element | null = element; node; node = node.parentElement) around.push(node);
  return around;
};

/** A dot's colour over a ground, white or black: a drawing that is clear around its lines shows on either. */
const cutDot = (print: Uint8ClampedArray, dot: number, ground = 255): [number, number, number] => {
  const alpha = print[dot * 4 + 3]! / 255;
  return [0, 1, 2].map((channel) => print[dot * 4 + channel]! * alpha + ground * (1 - alpha)) as [number, number, number];
};
const cutApart = (a: readonly number[], b: readonly number[]) => Math.max(Math.abs(a[0]! - b[0]!), Math.abs(a[1]! - b[1]!), Math.abs(a[2]! - b[2]!));
/** The grounds a drawing is compared on when what is behind it isn't one colour. */
const CUT_BLACK_WHITE = [255, 0];
const CUT_GROUNDS: CutGround[] = CUT_BLACK_WHITE;
const cutTone = (ground: CutGround, dot: number) => typeof ground === "number" ? ground : ground[dot]!;
const cutDotsApart = (a: Uint8ClampedArray, b: Uint8ClampedArray, dot: number, grounds: CutGround[] = CUT_GROUNDS) => Math.max(...grounds.map((ground) => cutApart(cutDot(a, dot, cutTone(ground, dot)), cutDot(b, dot, cutTone(ground, dot)))));

/** How many dots two prints draw differently, however little. */
const cutChanged = (a: CutPrint, b: CutPrint, skip?: (dot: number) => boolean) => {
  let changed = 0;
  if (a && b) for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) if (cutDotsApart(a, b, dot) > 8 && !skip?.(dot)) changed++;
  return changed;
};
/** How big a change is: each dot's own change squared, so a detailed picture that moves by a pixel, which changes every dot a little, is far from another picture. */
const cutSize = (a: CutPrint, b: CutPrint, skip?: (dot: number) => boolean) => {
  let size = 0;
  if (a && b) for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) if (!skip?.(dot)) size += cutDotsApart(a, b, dot) ** 2;
  return size;
};

/**
 * Whether two prints differ over a part big enough to be another picture, in a picture drawn at `box`. What changes only
 * along its edge is a border or a ring. `skip` leaves out the dots a moving part of a drawing takes, and `grounds` are the
 * colours behind it.
 */
function cutDiffers(a: Uint8ClampedArray, b: Uint8ClampedArray, box: CutBox, grounds: CutGround[], skip?: (dot: number) => boolean): boolean {
  const width = (box.right - box.left) / CUT_GRID;
  const height = (box.bottom - box.top) / CUT_GRID;
  let dots = 0;
  let [left, top, right, bottom] = [CUT_GRID, CUT_GRID, -1, -1];
  for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) {
    if (cutDotsApart(a, b, dot, grounds) <= 24 || skip?.(dot)) continue;
    const [x, y] = [dot % CUT_GRID, Math.floor(dot / CUT_GRID)];
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
    if (Math.min(x, CUT_GRID - x - 1) * width >= CUT_EDGE && Math.min(y, CUT_GRID - y - 1) * height >= CUT_EDGE) dots++;
  }
  // A dot's width is allowed for, since a grid's edge falls inside a dot.
  return dots * width * height >= CUT_AREA && (right - left + 2) * width >= CUT_SIDE && (bottom - top + 2) * height >= CUT_SIDE;
}

/** Whether a drawing only gained, lost or moved one mark, such as a ring's arc or the band behind a chart's bar, and the rest of it stands. */
function cutMarks(a: CutLook, b: CutLook): boolean {
  if (!a.drawing || !b.drawing || !a.print || !b.print) return false;
  const only = (from: CutDrawing, other: CutDrawing) => {
    const rest = other.shapes.map(({ key, paint }) => `${key}/${paint}`);
    return from.shapes.filter(({ key, paint }) => {
      const at = rest.indexOf(`${key}/${paint}`);
      if (at >= 0) rest.splice(at, 1);
      return at < 0;
    });
  };
  const [gone, come] = [only(a.drawing, b.drawing), only(b.drawing, a.drawing)];
  if (gone.length === a.drawing.shapes.length || come.length === b.drawing.shapes.length) return false;
  const went = gone.length === 1 && come.length === 1 && gone[0]!.paint === come[0]!.paint && gone[0]!.tag === come[0]!.tag && /^(rect|line|circle|ellipse)$/.test(gone[0]!.tag);
  if (gone.length > 0 && come.length > 0 && !went) return false;
  let changed = 0;
  for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) if (cutDotsApart(a.print, b.print, dot) > 24) changed++;
  // A mark that moved changes both places.
  return changed < CUT_GRID * CUT_GRID / (went ? 2 : 4);
}

type CutPart = { dots: number[]; left: number; top: number; wide: number | undefined; tall: number | undefined; plain: boolean };
const cutResized = (one: number | undefined, other: number | undefined) => one !== undefined && other !== undefined && Math.abs(one - other) > 1;
/** Whether a drawing that is clear but for one part shows that part in another place, as a highlight laid over a chart does. A part of one colour may take half of it, as a wide band does, but keeps its width and height: a square is no disc that moved. */
function cutMoved(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  const [one, other] = [a, b].map((print) => {
    const dots = Array.from({ length: CUT_GRID * CUT_GRID }, (_, dot) => dot).filter((dot) => print[dot * 4 + 3]! >= 25);
    const [across, along] = [dots.map((dot) => dot % CUT_GRID), dots.map((dot) => Math.floor(dot / CUT_GRID))];
    const [left, top, right, bottom] = [Math.min(...across), Math.min(...along), Math.max(...across), Math.max(...along)];
    // What reaches the drawing's edge may be cut off there, so its size is not known.
    return { dots, left, top, wide: left === 0 || right === CUT_GRID - 1 ? undefined : right - left, tall: top === 0 || bottom === CUT_GRID - 1 ? undefined : bottom - top, plain: dots.every((dot) => cutApart(cutDot(print, dot), cutDot(print, dots[0]!)) <= 24) };
  }) as [CutPart, CutPart];
  const most = Math.max(one.dots.length, other.dots.length);
  if (one.dots.length === 0 || other.dots.length === 0 || most > (one.plain && other.plain ? 0.55 : 0.3) * CUT_GRID * CUT_GRID) return false;
  if (one.plain && other.plain && (cutResized(one.wide, other.wide) || cutResized(one.tall, other.tall))) return false;
  const [right, down] = [other.left - one.left, other.top - one.top];
  // A figure that changes where it stands has not moved.
  if (right === 0 && down === 0) return false;
  const same = one.dots.filter((dot) => {
    const [x, y] = [dot % CUT_GRID + right, Math.floor(dot / CUT_GRID) + down];
    return x >= 0 && x < CUT_GRID && y >= 0 && y < CUT_GRID && b[(y * CUT_GRID + x) * 4 + 3]! >= 25 && cutApart(cutDot(a, dot), cutDot(b, y * CUT_GRID + x)) <= 24;
  });
  return same.length >= 0.85 * most;
}

/**
 * Whether two prints are one photo at two sizes or sharpnesses: alike once averaged over 8 by 8 parts, in all but a few. A blur
 * draws every part toward its neighbours, so parts that rise and fall together are alike too.
 */
function cutSamePhoto(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  let apart = 0;
  let parts = 0;
  const means: number[][][] = [];
  const step = CUT_GRID / 8;
  for (let part = 0; part < 64; part++) {
    const sums = [[0, 0, 0], [0, 0, 0]];
    for (let inner = 0; inner < step * step; inner++) {
      const dot = (Math.floor(part / 8) * step + Math.floor(inner / step)) * CUT_GRID + (part % 8) * step + inner % step;
      [a, b].forEach((print, index) => cutDot(print, dot).forEach((value, channel) => { sums[index]![channel]! += value / (step * step); }));
    }
    const each = cutApart(sums[0]!, sums[1]!);
    apart += each / 64;
    if (each > 32) parts++;
    means.push(sums);
  }
  if (apart < 16 && parts <= 3) return true;
  // Each channel is taken about its own mean, so two photos of one tint are not alike for that.
  const middle = [0, 1].map((print) => [0, 1, 2].map((channel) => means.reduce((sum, part) => sum + part[print]![channel]! / 64, 0)));
  let [both, first, second] = [0, 0, 0];
  for (const part of means) for (let channel = 0; channel < 3; channel++) {
    const [one, other] = [part[0]![channel]! - middle[0]![channel]!, part[1]![channel]! - middle[1]![channel]!];
    both += one * other;
    first += one * one;
    second += other * other;
  }
  return apart < 48 && both > 0.95 * Math.sqrt(first * second);
}

/** A print's colours over a ground in coarse steps, the most common first, each with its share of the dots. */
function cutColours(print: Uint8ClampedArray, ground: number): { colour: number[]; share: number }[] {
  const found = new Map<number, { colour: number[]; share: number }>();
  for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) {
    const colour = cutDot(print, dot, ground);
    const key = colour.reduce((sum, value) => sum * 8 + Math.min(7, Math.floor(value / 32)), 0);
    const entry = found.get(key) ?? { colour, share: 0 };
    entry.share += 1 / (CUT_GRID * CUT_GRID);
    found.set(key, entry);
  }
  return [...found.values()].sort((a, b) => b.share - a.share);
}
const cutGrey = (colour: readonly number[]) => Math.max(...colour) - Math.min(...colour) <= 24;
/** Whether a print is one even colour, as a blank place or a skeleton is; a cover with a small title, or a drawing in thin lines, is a picture. */
function cutEven(print: Uint8ClampedArray): boolean {
  return [255, 0].every((ground) => {
    const main = cutColours(print, ground)[0]!.colour;
    let away = 0;
    for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) {
      if (cutApart(cutDot(print, dot, ground), main) > 48) away++;
    }
    return away < 0.015 * CUT_GRID * CUT_GRID;
  });
}
/** Whether a print is a grey drawing of three close tones or fewer, as the figure that holds a photo's place is; black on white is a drawing. */
function cutPlaceholder(print: Uint8ClampedArray): boolean {
  const tones = cutColours(print, 255).filter(({ share }) => share >= 0.02).map(({ colour }) => colour);
  const lights = tones.map((colour) => Math.max(...colour));
  return tones.length <= 3 && tones.every(cutGrey) && Math.max(...lights) - Math.min(...lights) <= 128;
}
/** How sharply a print changes from one dot to the next: a preview that stands in for its photo is smoother than the photo. A blur spreads a change over more dots, so each is squared. */
function cutDetail(print: Uint8ClampedArray): number {
  let sum = 0;
  for (let dot = 0; dot < CUT_GRID * (CUT_GRID - 1); dot++) if (dot % CUT_GRID < CUT_GRID - 1) sum += cutApart(cutDot(print, dot), cutDot(print, dot + 1)) ** 2 + cutApart(cutDot(print, dot), cutDot(print, dot + CUT_GRID)) ** 2;
  return sum;
}
/** The share of a print that hides what is behind it, or, with a lower `least`, that draws anything. */
function cutSolid(print: CutPrint | undefined, least = 230): number {
  if (!print) return 1;
  let solid = 0;
  for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) if (print[dot * 4 + 3]! >= least) solid++;
  return solid / (CUT_GRID * CUT_GRID);
}
/**
 * Whether `middle` is a blend of two prints: most of what changed stands between them, and all of it about as far along, as a fade
 * takes it. A scene that cut in dim and then brightens is further along in some parts than in others.
 */
function cutBlend(a: Uint8ClampedArray, middle: Uint8ClampedArray, b: Uint8ClampedArray, grounds: CutGround[]): boolean {
  let changed = 0;
  const between: number[] = [];
  for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) {
    // On the ground where the two are furthest apart, since a white drawing's fade shows on black alone.
    const tone = grounds.map((ground) => cutTone(ground, dot)).reduce((best, each) => cutApart(cutDot(a, dot, each), cutDot(b, dot, each)) > cutApart(cutDot(a, dot, best), cutDot(b, dot, best)) ? each : best);
    const [from, at, to] = [cutDot(a, dot, tone), cutDot(middle, dot, tone), cutDot(b, dot, tone)];
    const apart = cutApart(from, to);
    if (apart <= 24) continue;
    changed++;
    // How far along the way from one colour to the other it is, and how far off that way: another picture is off it.
    const way = to.map((value, channel) => value - from[channel]!);
    const along = way.reduce((sum, value, channel) => sum + value * (at[channel]! - from[channel]!), 0) / way.reduce((sum, value) => sum + value * value, 0);
    if (along > 0.08 && along < 0.92 && cutApart(at, from.map((value, channel) => value + way[channel]! * along)) <= Math.min(32, apart / 2)) between.push(along);
  }
  if (changed === 0 || between.length < changed / 2) return false;
  const middling = between.sort((one, other) => one - other)[between.length >> 1]!;
  return between.filter((along) => Math.abs(along - middling) <= 0.08).length >= 0.75 * between.length;
}

/**
 * Whether `middle` is a moment of a crossfade in one drawing, in which `a` fades out while `b` fades in over it. What is behind
 * them shows through midway, so its dots stand off the way from one picture to the other. White and black grounds tell how clear
 * it is there, which says how far along the fade is; one picture alone at that clearness is a dip, and fits less well.
 */
function cutCrossfade(a: Uint8ClampedArray, middle: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  const dots = Array.from({ length: CUT_GRID * CUT_GRID }, (_, dot) => dot).filter((dot) => cutDotsApart(a, b, dot) > 24);
  /** How far a dot stands from the crossfade at `share`, from `a` alone and from `b` alone. */
  const off = (dot: number, share: number) => CUT_BLACK_WHITE.reduce(([both, first, second], ground) => {
    const [from, at, to] = [cutDot(a, dot, ground), cutDot(middle, dot, ground), cutDot(b, dot, ground)];
    const hides = b[dot * 4 + 3]! / 255;
    const clear = share * (1 - share);
    const blend = to.map((value, channel) => share * value + (1 - share) * (1 - share * hides) * from[channel]! + clear * hides * ground);
    const alone = (print: number[]) => cutApart(at, print.map((value) => (1 - clear) * value + clear * ground));
    return [Math.max(both, cutApart(at, blend)), Math.max(first, alone(from)), Math.max(second, alone(to))] as [number, number, number];
  }, [0, 0, 0] as [number, number, number]);
  const some = dots.filter((_, index) => index % Math.ceil(dots.length / 64) === 0);
  let best = { share: 0, away: Infinity };
  for (let share = 0.15; share <= 0.76; share += 0.02) {
    const away = some.reduce((sum, dot) => sum + off(dot, share)[0], 0);
    if (away < best.away) best = { share, away };
  }
  if (best.share === 0) return false;
  const each = dots.map((dot) => off(dot, best.share));
  const total = (index: 0 | 1 | 2) => each.reduce((sum, away) => sum + away[index], 0);
  return each.filter(([both]) => both <= 8).length >= 0.8 * dots.length && total(0) < 0.5 * Math.min(total(1), total(2));
}

/** The dialog or popover on the browser's top layer that holds an element. */
const cutOnTop = (element: Element): Element | null => {
  try {
    return element.closest(":modal, :popover-open");
  } catch {
    return null;
  }
};
/** Which of two elements is drawn in front, from their stacking order: over 0 when `a` is. */
function cutInFront(a: Element, b: Element): number {
  const [over, under] = [cutOnTop(a), cutOnTop(b)];
  if (over !== under) return over && (!under || !over.contains(under)) ? 1 : -1;
  if (a.contains(b)) return -1;
  if (b.contains(a)) return 1;
  const above = new Set(cutAround(a));
  const shared = cutAround(b).find((node) => above.has(node));
  const level = (element: Element) => {
    const path = cutAround(element);
    path.length = Math.max(0, shared ? path.indexOf(shared) : path.length);
    let at = -0.5;
    for (const node of path.reverse()) {
      const style = getComputedStyle(node);
      const parent = node.parentElement ? getComputedStyle(node.parentElement).display : "";
      const layered = style.position !== "static" || /flex|grid/.test(parent);
      const z = layered && style.zIndex !== "auto" ? Number(style.zIndex) : undefined;
      if (z !== undefined) return z;
      if (style.opacity !== "1" || style.transform !== "none" || style.filter !== "none" || style.isolation === "isolate" || style.willChange !== "auto") return Math.max(at, 0);
      if (style.position !== "static") at = Math.max(at, 0);
    }
    return at;
  };
  return level(a) - level(b) || (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_PRECEDING ? 1 : -1);
}

/** A url() in a computed background, or "" when it draws no picture. */
const cutBackground = (value: string): string => /url\((?:"((?:[^"\\]|\\.)*)"|([^)]*))\)/.exec(value)?.slice(1).find(Boolean) ?? "";

/** Taken before the page or a test wraps `setTimeout`, so nothing that follows the page's timers takes this one for the page's. */
const cutSetTimeout: typeof setTimeout = typeof window === "undefined" ? setTimeout : window.setTimeout.bind(window);

/**
 * Watches the page's pictures (an img, a canvas, an SVG drawing and a background image, each at least 80 by 80 px) and reports
 * each place where one hard cut to another, once. `visible` is the part of an element that shows, inside what clips it.
 */
export function createHardCuts({ visible, found, unsure }: {
  visible: (element: Element) => CutBox;
  found: (element: Element, detail: string) => void;
  unsure: (reason: string) => void;
}) {
  const looks = new Map<Element, CutLook>();
  const arriving = new WeakMap<Element, { source: string; image: HTMLImageElement; since: number; stood: boolean }>();
  const pictures = new Map<string, CutPrint>();
  const covers = new WeakMap<Element, { key: string; fill: Uint8Array; stroke: Uint8Array }>();
  const drawn = new Set<Element>();
  /** The parts inside a drawing that move, when each last did, and whether it goes on for ever. */
  const movers = new Map<Element, { at: number; loop: boolean; paints: boolean; fades: boolean }>();
  /** Notes a part's animation. Two that run on one part in the same frame are kept together: one may blink it while the other moves it. */
  const noteMover = (target: Element, now: number, { loop, paints, fades }: { loop: boolean; paints: boolean; fades: boolean }) => {
    const other = movers.get(target);
    movers.set(target, other?.at === now ? { at: now, loop: loop && other.loop, paints: paints || other.paints, fades: fades || other.fades } : { at: now, loop, paints, fades });
  };
  const costs = new WeakMap<Element, { from: number; spent: number }>();
  const costly = new Map<Element, number>();
  /** Elements just added or restyled, which may have a new background. */
  const suspects = new Set<Element>();
  /** Presses and keys that are down, when and where each went down, and whether a pointer has moved far enough since to drag. */
  const down = new Map<string, { began: number; x: number; y: number; around: Element[]; drags: boolean }>();
  /** When a person dragged or turned a wheel, and on what: a picture they spin coasts on after they let go. */
  const drags: { at: number; around: Element[] }[] = [];
  /**
   * What the page changed and when, and whether it did so while it handled something a person did: only that tells their doing
   * from what happens meanwhile. `added` is an element that came with all that is in it.
   */
  const changes: { at: number; element: Element; answer: boolean; added: boolean }[] = [];
  const latest = new WeakMap<Element, { at: number; answer: boolean; added: boolean }>();
  let answering = false;
  const changed = (element: Element, added = false) => {
    const [at, past] = [performance.now(), latest.get(element)];
    // One drawing takes many strokes.
    if (past && past.answer === answering && past.added === added && at - past.at < 4) return;
    const change = { at, element, answer: answering, added };
    latest.set(element, change);
    changes.push(change);
  };
  let turn = 0;
  let linked = -Infinity;
  let released: { began: number; at: number } | undefined;
  const chosen: { element: Element; at: number }[] = [];
  const reported: CutBox[] = [];
  /** The places that play, and when each last changed. */
  let playing: { box: CutBox; at: number }[] = [];
  let leaving: CutLeaving[] = [];
  let candidates: CutCandidate[] = [];
  let elements: Element[] = [];
  let standing = new Map<CutLook, number>();
  /** The looks whose weight had stayed the same for a while by the last frame. */
  let constant = new Map<CutLook, number>();
  let places: CutPlace[] = [];
  let placesDue = true;
  // Frames left in which the page may have changed: `rescan` looks for its pictures again, `reread` at those already found.
  let rescan = 2;
  let reread = 2;
  let searched = -Infinity;
  let searchCost = 0;
  let last = 0;
  let clock = 0;
  let quietSince = 0;
  let scrolled: { target: Node; at: number } | undefined;
  let tabbed = -Infinity;
  let themed = -Infinity;
  /** When the page last went from light to dark or back, which swaps its photos too. */
  let darkened = -Infinity;
  let paged = -Infinity;
  let address = location.pathname + location.hash;
  /** What paints most of the window, and its colour. */
  let grounds = new Map<Element, string>();
  const grounded = new WeakMap<Element, number>();
  const paper = () => {
    const sheet = document.createElement("canvas");
    sheet.width = sheet.height = CUT_GRID;
    return sheet.getContext("2d", { willReadFrequently: true });
  };
  let context = paper();
  const colours = new Map<string, number[]>();

  const readSheet = (draw: (to: CanvasRenderingContext2D) => void): CutPrint => {
    if (!context) return null;
    context.clearRect(0, 0, CUT_GRID, CUT_GRID);
    try {
      draw(context);
      return context.getImageData(0, 0, CUT_GRID, CUT_GRID).data;
    } catch {
      // Another origin's picture spoils the canvas it is drawn on, for good.
      context = paper();
      return null;
    }
  };
  const colourOf = (value: string): number[] => {
    let colour = colours.get(value);
    if (!colour) {
      const print = readSheet((to) => {
        to.fillStyle = "#000";
        to.fillStyle = value;
        to.fillRect(0, 0, 1, 1);
      });
      colours.set(value, colour = print ? [...print.slice(0, 4)] : [0, 0, 0, 255]);
    }
    return colour;
  };
  const hashOf = (text: string): number => {
    let hash = 7;
    for (let index = 0; index < text.length; index++) hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
    return hash;
  };
  /** A colour that stands for a paint inside a drawing, which has no one colour: the same name gives the same one. */
  const standIn = (text: string): number[] => {
    const hash = hashOf(text);
    return [hash & 255, (hash >> 8) & 255, (hash >> 16) & 255, 255];
  };
  /** A pattern that stands for a symbol or a picture inside a drawing, in the colours it draws: the same text gives the same one. */
  const standPattern = (text: string, drawnIn: number[][]) => {
    const inks = drawnIn.some((colour) => colour[3]! > 0) ? drawnIn : [standIn(text), standIn(`${text}/`)];
    const hash = hashOf(text);
    const cells = Array.from({ length: 64 }, (_, cell) => {
      let mix = hash ^ Math.imul(cell + 1, 0x9e3779b1);
      mix = Math.imul(mix ^ (mix >>> 15), 0x85ebca6b);
      mix = Math.imul(mix ^ (mix >>> 13), 0xc2b2ae35);
      return inks[((mix ^ (mix >>> 16)) >>> 0) % inks.length]!;
    });
    const part = (value: number) => Math.min(7, Math.max(0, Math.floor(value * 8)));
    return (x: number, y: number) => cells[part(y) * 8 + part(x)]!;
  };
  const written = (element: Element) => [...element.attributes].filter(({ name }) => !/^(class|style|id|fill|stroke|opacity|data-.*|aria-.*)$/.test(name)).map(({ name, value }) => `${name}=${value}`).join();
  /** A paint of close shades reads the same, however it is spelled. */
  const shade = (value: string) => value === "none" ? value : value.startsWith("url(") ? "url" : colourOf(value).map((channel) => Math.round(channel / 48)).join();
  /** A gradient's stops and direction, or a pattern that stands for a symbol, from what it draws and not its name. `user` is the `<use>` that draws it. */
  const serverOf = (name: string, user?: Element): { text: string; colour: (x: number, y: number) => number[] } => {
    const server = document.getElementById(name);
    const linear = server instanceof SVGLinearGradientElement;
    if (server && (linear || server instanceof SVGRadialGradientElement)) {
      let from: Element | null = server;
      for (let hop = 0; from && hop < 4 && !from.querySelector("stop"); hop++) from = document.getElementById((from.getAttribute("href") ?? from.getAttribute("xlink:href") ?? "").slice(1));
      const stops = [...from?.querySelectorAll("stop") ?? []].map((stop) => {
        const style = getComputedStyle(stop);
        const colour = colourOf(style.stopColor);
        return { at: (stop as SVGStopElement).offset.animVal, colour: [...colour.slice(0, 3), colour[3]! * Number(style.stopOpacity)] };
      });
      const part = (attribute: string, otherwise: number) => {
        const value = server.getAttribute(attribute) ?? "";
        const number = Number.parseFloat(value) / (value.endsWith("%") ? 100 : 1);
        return Number.isNaN(number) || server.getAttribute("gradientUnits") === "userSpaceOnUse" ? otherwise : number;
      };
      const [x1, y1, x2, y2] = linear ? [part("x1", 0), part("y1", 0), part("x2", 1), part("y2", 0)] : [part("cx", 0.5), part("cy", 0.5), part("r", 0.5), 0];
      return {
        text: `${linear}/${[x1, y1, x2, y2].join()}/${stops.map(({ at, colour }) => `${at}:${colour.join()}`).join(";")}`,
        colour: (x, y) => {
          const length = (x2 - x1) ** 2 + (y2 - y1) ** 2;
          const along = linear ? (length === 0 ? 1 : ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / length) : Math.hypot(x - x1, y - y1) / (x2 || 1);
          const next = stops.findIndex(({ at }) => at >= along);
          if (next <= 0) return (next === 0 ? stops[0] : stops.at(-1))?.colour ?? [0, 0, 0, 0];
          const [a, b] = [stops[next - 1]!, stops[next]!];
          const share = b.at === a.at ? 1 : (along - a.at) / (b.at - a.at);
          return a.colour.map((value, channel) => value + (b.colour[channel]! - value) * share);
        },
      };
    }
    // Where a symbol leaves a paint to whoever uses it, the `<use>` gives it.
    const paintOf = (shape: Element, which: "fill" | "stroke") => {
      const own = getComputedStyle(shape)[which];
      if (!user) return own;
      let value = "";
      for (let node: Element | null = shape; node && node !== server!.parentElement && !value; node = node.parentElement) value = (node as SVGElement).style.getPropertyValue(which) || (node.getAttribute(which) ?? "");
      if (/^currentcolor$/i.test(value)) return getComputedStyle(user).color;
      const outside = server!.parentElement;
      return value || !outside || own !== getComputedStyle(outside)[which] ? own : getComputedStyle(user)[which];
    };
    const inks = [[0, 0, 0, 0]];
    const text = server ? [...(server.matches(CUT_SHAPES) ? [server] : []), ...server.querySelectorAll(CUT_SHAPES)].map((shape) => {
      const paints = [paintOf(shape, "fill"), paintOf(shape, "stroke")];
      for (const paint of paints) if (paint !== "none") inks.push(/^(url|context-)/.test(paint) ? standIn(paint) : colourOf(paint));
      return `${shape.tagName} ${written(shape)} ${paints.map(shade).join(" ")}`;
    }).join(";") : name;
    return { text, colour: standPattern(text, inks) };
  };
  const shapesOf = (svg: Element) => [...svg.querySelectorAll(CUT_SHAPES)].filter((shape) => !shape.closest("defs, clipPath, mask, symbol, marker, pattern")).slice(0, 200);
  /** The part inside a drawing that holds this shape and moves, or moved a moment ago. */
  const moverOf = (shape: Element, svg: Element, now: number) => {
    for (let node: Element | null = shape; node && node !== svg; node = node.parentElement) {
      const mover = movers.get(node);
      if (mover && now - mover.at <= CUT_HELD_MS) return mover;
    }
    return undefined;
  };
  /** The dots a shape's fill and its stroke take, kept while its geometry stays the same. */
  const coverOf = (shape: Element, key: string, frame: DOMRect, slack: number, filled: boolean) => {
    const kept = covers.get(shape);
    if (kept?.key === key) return kept;
    const cover = { key, fill: new Uint8Array(CUT_GRID * CUT_GRID), stroke: new Uint8Array(CUT_GRID * CUT_GRID) };
    const box = shape.getBoundingClientRect();
    const geometry = shape instanceof SVGGeometryElement ? shape : undefined;
    const matrix = geometry?.getScreenCTM()?.inverse();
    for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) {
      const x = frame.left + (dot % CUT_GRID + 0.5) / CUT_GRID * frame.width;
      const y = frame.top + (Math.floor(dot / CUT_GRID) + 0.5) / CUT_GRID * frame.height;
      if (x < box.left - slack || x > box.right + slack || y < box.top - slack || y > box.bottom + slack) continue;
      if (geometry && matrix) {
        const point = { x: matrix.a * x + matrix.c * y + matrix.e, y: matrix.b * x + matrix.d * y + matrix.f };
        if (filled && geometry.isPointInFill(point)) cover.fill[dot] = 1;
        if (slack > 0 && geometry.isPointInStroke(point)) cover.stroke[dot] = 1;
      } else cover.fill[dot] = 1;
    }
    covers.set(shape, cover);
    return cover;
  };
  /**
   * Reads an SVG drawing from its shapes' geometry and colours: drawing it as an image would lose the page's styles. The same
   * drawing comes back while nothing it draws has changed, whatever changed it: its markup, a class, a group or a style.
   */
  const readDrawing = (svg: Element, now: number, old: CutDrawing | undefined): CutDrawing => {
    const frame = svg.getBoundingClientRect();
    const near = (value: number) => Math.round(value * 500) / 500;
    const wrote = new Map<Element, string>();
    const servers = new Map<string, ReturnType<typeof serverOf>>();
    const server = (name: string, user?: Element) => {
      const key = user ? `${name} ${getComputedStyle(user).fill} ${getComputedStyle(user).stroke} ${getComputedStyle(user).color}` : name;
      let known = servers.get(key);
      if (!known) servers.set(key, known = serverOf(name, user));
      return known;
    };
    const serverName = (value: string) => /^url\(["']?[^"')#]*#([^"')]+)/.exec(value)?.[1];
    const reference = (shape: Element) => shape.getAttribute("href") ?? shape.getAttribute("xlink:href") ?? "";
    const shapes = frame.width === 0 || frame.height === 0 ? [] : shapesOf(svg).flatMap((shape) => {
      const attributes = shape.tagName + [...shape.attributes].map(({ name, value }) => `${name}=${value}`).join();
      const style = getComputedStyle(shape);
      const box = shape.getBoundingClientRect();
      // What its own animation draws is no change of the shape.
      let set = 1;
      for (let node: Element | null = shape; node && node !== svg; node = node.parentElement) if (!movers.get(node)?.fades) set *= Number(getComputedStyle(node).opacity);
      wrote.set(shape, moverOf(shape, svg, now)?.paints ? attributes : `${attributes}/${style.fill}/${style.stroke}/${style.visibility}/${near(set)}/${box.width === 0 && box.height === 0}`);
      if (box.width === 0 && box.height === 0) return [];
      let clear = style.visibility === "visible" ? 1 : 0;
      for (let node: Element | null = shape; node && node !== svg; node = node.parentElement) clear *= Number(getComputedStyle(node).opacity);
      const moves = moverOf(shape, svg, now) !== undefined;
      if (clear < 0.05 && !moves) return [];
      const place = shape instanceof SVGGeometryElement ? shape.getScreenCTM() : null;
      const slack = style.stroke === "none" ? 0 : (Number.parseFloat(style.strokeWidth) || 0) * (place ? Math.hypot(place.a, place.b) : 1);
      const at = [(box.left - frame.left) / frame.width, (box.top - frame.top) / frame.height, box.width / frame.width, box.height / frame.height,
        ...(place ? [place.a / frame.width, place.b / frame.height, place.c / frame.width, place.d / frame.height].map((value) => value * 100) : [])].map(near).join();
      const drawnWith = [style.fill, style.stroke].map(serverName).map((name) => name ? server(name).text : "");
      if (shape.tagName === "use" && reference(shape).startsWith("#")) drawnWith.push(server(reference(shape).slice(1), shape).text);
      let shown = style.visibility === "visible" || moverOf(shape, svg, now)?.loop ? 1 : 0;
      for (let node: Element | null = shape; node && node !== svg; node = node.parentElement) {
        const mover = movers.get(node);
        if (!mover?.loop || !mover.fades) shown *= Number(getComputedStyle(node).opacity);
      }
      const groups: { node: Element; clear: number; shown: number }[] = [];
      for (let node = shape.parentElement; node && node !== svg; node = node.parentElement) {
        const [mover, opacity] = [movers.get(node), Number(getComputedStyle(node).opacity)];
        if (opacity !== 1) groups.unshift({ node, clear: opacity, shown: mover?.loop && mover.fades ? 1 : opacity });
      }
      return [{ shape, tag: shape.tagName, style, clear, shown, groups, slack, key: `${at}/${written(shape)}/${style.getPropertyValue("d")}/${near(slack / frame.width)}/${style.fill === "none"}`, paint: `${drawnWith.join()}/${style.fill}/${style.fillOpacity}/${style.stroke}/${style.strokeOpacity}/${near(clear)}` }];
    });
    const signature = shapes.map(({ key, paint, shown }) => `${key}/${paint}/${near(shown)}`).join("|");
    if (old?.signature === signature) return old;
    const print = new Uint8ClampedArray(CUT_GRID * CUT_GRID * 4);
    const blinks = shapes.some(({ clear, shown }) => clear !== shown);
    const full = blinks ? new Uint8ClampedArray(CUT_GRID * CUT_GRID * 4) : print;
    const top: (Element | undefined)[] = [];
    const lay = (to: Uint8ClampedArray, dot: number, colour: number[], share: number) => {
      const over = colour[3]! * share / 255;
      const under = to[dot * 4 + 3]! / 255 * (1 - over);
      const alpha = over + under;
      for (let channel = 0; channel < 3; channel++) to[dot * 4 + channel] = alpha === 0 ? 0 : (colour[channel]! * over + to[dot * 4 + channel]! * under) / alpha;
      to[dot * 4 + 3] = alpha * 255;
    };
    // A group that is part clear is drawn whole first, so what is behind a shape in it doesn't show through the shape twice.
    const layers = [{ node: svg, clear: 1, shown: 1, print, full }];
    const closeTo = (depth: number) => {
      while (layers.length > depth) {
        const [layer, under] = [layers.pop()!, layers.at(-1)!];
        for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) {
          if (layer.print[dot * 4 + 3]! > 0) lay(under.print, dot, [...layer.print.subarray(dot * 4, dot * 4 + 4)], layer.clear);
          if (blinks && layer.full[dot * 4 + 3]! > 0) lay(under.full, dot, [...layer.full.subarray(dot * 4, dot * 4 + 4)], layer.shown);
        }
      }
    };
    for (const { shape, style, clear, shown, groups, slack, key } of shapes) {
      const shared = groups.findIndex(({ node }, index) => layers[index + 1]?.node !== node);
      closeTo(1 + (shared < 0 ? groups.length : shared));
      for (const group of groups.slice(layers.length - 1)) {
        const sheet = new Uint8ClampedArray(CUT_GRID * CUT_GRID * 4);
        layers.push({ ...group, print: sheet, full: blinks ? new Uint8ClampedArray(CUT_GRID * CUT_GRID * 4) : sheet });
      }
      const sheet = layers.at(-1)!;
      // What the shape's own opacity leaves of it, in its group.
      const [own, ownShown] = [groups.reduce((share, group) => group.clear === 0 ? 0 : share / group.clear, clear), groups.reduce((share, group) => group.shown === 0 ? 0 : share / group.shown, shown)];
      const cover = coverOf(shape, key, frame, slack, style.fill !== "none");
      const box = shape.getBoundingClientRect();
      type Paint = (dot: number) => number[];
      /** Where in the shape's own box a dot falls, from 0 to 1. */
      const within = (dot: number) => [(frame.left + (dot % CUT_GRID + 0.5) / CUT_GRID * frame.width - box.left) / Math.max(1, box.width), (frame.top + (Math.floor(dot / CUT_GRID) + 0.5) / CUT_GRID * frame.height - box.top) / Math.max(1, box.height)] as const;
      const paint = (value: string, opacity: string): Paint | undefined => {
        if (value === "none") return undefined;
        const name = serverName(value);
        const faded = (colour: number[]) => [colour[0]!, colour[1]!, colour[2]!, colour[3]! * Number(opacity)];
        if (name) return (dot) => faded(server(name).colour(...within(dot)));
        const colour = faded(value.startsWith("context-") ? standIn(value) : colourOf(value));
        return () => colour;
      };
      const other = reference(shape);
      const pattern = shape instanceof SVGGeometryElement ? undefined : shape.tagName === "use" && other.startsWith("#") ? server(other.slice(1), shape).colour : standPattern(other, []);
      const stand: Paint = (dot) => {
        const colour = pattern!(...within(dot));
        return colour;
      };
      const [fill, stroke] = shape instanceof SVGGeometryElement
        ? [paint(style.fill, style.fillOpacity), paint(style.stroke, style.strokeOpacity)]
        : [stand, undefined];
      for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) {
        const colour = (cover.stroke[dot] ? stroke : undefined)?.(dot) ?? (cover.fill[dot] ? fill : undefined)?.(dot);
        if (!colour) continue;
        if (colour[3]! * clear >= 13) top[dot] = shape;
        lay(sheet.print, dot, colour, own);
        if (blinks) lay(sheet.full, dot, colour, ownShown);
      }
    }
    closeTo(1);
    return { signature, shapes: shapes.map(({ key, paint, tag }) => ({ key, paint, tag })), print, full, top, written: wrote };
  };
  /** The dots where a drawing's own moving part is on top. A part that always moves hides nothing but itself, while its shapes stay the same. */
  const movingDots = (svg: Element, now: number, old: CutDrawing, next: CutDrawing) => {
    const moves = new Map<Element, boolean>();
    const shapeMoves = (shape: Element | undefined) => {
      if (!shape) return false;
      let known = moves.get(shape);
      if (known === undefined) {
        const mover = moverOf(shape, svg, now);
        moves.set(shape, known = mover !== undefined && (!mover.loop || (old.written.has(shape) && old.written.get(shape) === next.written.get(shape))));
      }
      return known;
    };
    return (dot: number) => shapeMoves(old.top[dot]) || shapeMoves(next.top[dot]);
  };
  /** An image's print as its element draws it: `object-fit` leaves clear bands or cuts its edges. */
  const imagePrint = (image: HTMLImageElement, fit: string, box: CutBox): CutPrint => readSheet((to) => {
    const [width, height] = [Math.max(1, box.right - box.left), Math.max(1, box.bottom - box.top)];
    const [own, tall] = [image.naturalWidth || width, image.naturalHeight || height];
    const contain = Math.min(width / own, height / tall);
    const scale = fit === "contain" ? contain : fit === "cover" ? Math.max(width / own, height / tall) : fit === "none" ? 1 : fit === "scale-down" ? Math.min(1, contain) : undefined;
    const [wide, high] = scale === undefined ? [CUT_GRID, CUT_GRID] : [own * scale / width * CUT_GRID, tall * scale / height * CUT_GRID];
    to.imageSmoothingQuality = "high";
    to.drawImage(image, (CUT_GRID - wide) / 2, (CUT_GRID - high) / 2, wide, high);
  });
  /** A picture's print, read once for each source and shape it is drawn in. */
  const picturePrint = (source: string, image: HTMLImageElement, fit: string, box: CutBox): CutPrint => {
    const key = `${fit}/${((box.right - box.left) / Math.max(1, box.bottom - box.top)).toFixed(2)}/${source}`;
    const kept = pictures.get(key);
    if (kept !== undefined) return kept;
    if (pictures.size >= 200) pictures.clear();
    const print = imagePrint(image, fit, box);
    pictures.set(key, print);
    return print;
  };

  const pictureKind = (element: Element): CutLook["kind"] | undefined =>
    element instanceof HTMLImageElement ? "image" : element instanceof HTMLCanvasElement ? "canvas" : element instanceof SVGSVGElement ? "svg" : undefined;
  const groundOf = (element: Element) => {
    const { backgroundColor, backgroundImage } = getComputedStyle(element);
    return cutBackground(backgroundImage) ? backgroundColor : `${backgroundColor} ${backgroundImage}`;
  };
  /** How light a ground is; a clear one shows the white page. */
  const lightness = (ground: string) => {
    const [red, green, blue, alpha] = colourOf(ground.slice(0, ground.indexOf(")") + 1) || "transparent");
    return 255 - (255 - (red! + green! + blue!) / 3) * alpha! / 255;
  };
  /**
   * What a drawing stands on, dot by dot: the colours and pictures behind it there, added up from the nearest until
   * they hide the rest; white and black where that can't be told.
   */
  const groundsOf = (element: Element): CutGround[] => {
    if (!element.isConnected) return CUT_GROUNDS;
    const shown = visible(element);
    const frame = element.getBoundingClientRect();
    const { left, top, right, bottom } = cutArea(shown) > 0 ? shown : frame;
    const points = [1, 3, 5].flatMap((across) => [1, 3, 5].map((along) => [left + (right - left) * across / 6, top + (bottom - top) * along / 6] as const));
    const around = cutAround(element);
    // The browser leaves out what takes no pointer, as a backdrop often doesn't, so the parts beside it and in those are looked at too.
    const passed: Element[] = [];
    let reads = 300;
    for (const parent of around.slice(1)) for (const beside of [...parent.children].slice(0, 50)) {
      if (around.includes(beside)) continue;
      for (const node of [beside, ...[...beside.querySelectorAll("*")].slice(0, 50)]) {
        if (reads-- <= 0) break;
        const box = node.getBoundingClientRect();
        if (cutShared(box, { left, top, right, bottom }) > 0 && getComputedStyle(node).pointerEvents === "none") passed.push(node);
      }
    }
    const behind = [...new Set([...points.flatMap(([x, y]) => document.elementsFromPoint(x, y)), ...passed])].filter((node) => !element.contains(node) && !node.contains(element) && cutInFront(node, element) < 0);
    // Where a part beside its parents stands behind it, that part is nearer than the parents they share.
    const nearer = (node: Element) => around.findIndex((parent) => parent.contains(node)) - 0.5;
    const order = [...around.map((node, index) => ({ node, index })), ...behind.map((node) => ({ node, index: nearer(node) }))].sort((one, other) => one.index - other.index || cutInFront(other.node, one.node));
    const tones = new Float32Array(CUT_GRID * CUT_GRID);
    /** How much of what is further back still shows at each dot. */
    const clear = new Float32Array(CUT_GRID * CUT_GRID).fill(1);
    const lay = (node: Element, colourAt: (across: number, along: number) => ArrayLike<number>) => {
      const own = around.includes(node) ? 1 : opacityOf(node);
      // The page's own ground fills the window, whatever its size.
      const box = node === document.body || node === document.documentElement ? frame : node.getBoundingClientRect();
      for (let dot = 0; dot < tones.length; dot++) {
        if (clear[dot]! < 0.1) continue;
        const across = (frame.left + (dot % CUT_GRID + 0.5) / CUT_GRID * frame.width - box.left) / Math.max(1, box.width);
        const along = (frame.top + (Math.floor(dot / CUT_GRID) + 0.5) / CUT_GRID * frame.height - box.top) / Math.max(1, box.height);
        if (across < 0 || across >= 1 || along < 0 || along >= 1) continue;
        const colour = colourAt(across, along);
        const hides = colour[3]! / 255 * own;
        // A tint this faint tells no pale drawing from the page.
        if (hides < 0.15) continue;
        tones[dot] = tones[dot]! + clear[dot]! * hides * (colour[0]! + colour[1]! + colour[2]!) / 3;
        clear[dot] = clear[dot]! * (1 - hides);
      }
    };
    for (const { node } of order) {
      if (clear.every((share) => share < 0.1)) break;
      if (!around.includes(node) && opacityOf(node) < 0.1) continue;
      const { backgroundColor, backgroundImage } = getComputedStyle(node);
      if (backgroundImage !== "none" || (node !== element && pictureKind(node))) {
        const print = node === element ? undefined : looks.get(node)?.print;
        if (!print) return CUT_GROUNDS;
        lay(node, (across, along) => {
          const dot = Math.floor(along * CUT_GRID) * CUT_GRID + Math.floor(across * CUT_GRID);
          return print.subarray(dot * 4, dot * 4 + 4);
        });
      }
      const colour = colourOf(backgroundColor);
      if (colour[3]! > 0) lay(node, () => colour);
    }
    if (clear.every((share) => share < 0.1)) return [tones.map((tone, dot) => tone / (1 - clear[dot]!))];
    return (/dark/.test(getComputedStyle(document.documentElement).colorScheme) ? [255, 0] : [255]).map((page) => tones.map((tone, dot) => tone + clear[dot]! * page));
  };
  /** Whether an element's two prints differ on what is behind it. White and black set the most they can, and what is solid shows no ground, so most changes need no search for one. */
  const differs = (a: Uint8ClampedArray, b: Uint8ClampedArray, box: CutBox, element: Element, skip?: (dot: number) => boolean) =>
    cutDiffers(a, b, box, CUT_GROUNDS, skip) && ((cutSolid(a, 250) === 1 && cutSolid(b, 250) === 1) || cutDiffers(a, b, box, groundsOf(element), skip));
  /** Finds the page's pictures. The search for backgrounds reads every element's style, so on a big page it is spaced out. */
  const collect = (now: number) => {
    const known = new Set(elements);
    elements = [...document.body?.querySelectorAll("img, canvas, svg") ?? []].filter((element) => pictureKind(element) && !(element instanceof SVGSVGElement && element.parentElement?.closest("svg")));
    if (now - searched < 10 * searchCost) {
      const has = new Set(elements);
      for (const element of [...known, ...suspects]) {
        if (has.has(element) || !element.isConnected || pictureKind(element) || !(element instanceof HTMLElement)) continue;
        if (!known.has(element) && !cutBackground(getComputedStyle(element).backgroundImage)) continue;
        has.add(element);
        elements.push(element);
      }
      suspects.clear();
      return false;
    }
    const from = performance.now();
    const found = new Map<Element, string>();
    for (const element of [document.documentElement, ...document.querySelectorAll("body, body *")]) {
      if (!(element instanceof HTMLElement) || pictureKind(element)) continue;
      const page = element === document.documentElement || element === document.body;
      const [width, height] = page ? [innerWidth, innerHeight] : [element.offsetWidth, element.offsetHeight];
      if (width < CUT_SIDE || height < CUT_SIDE) continue;
      if (looks.has(element) || cutBackground(getComputedStyle(element).backgroundImage)) elements.push(element);
      if (width * height >= CUT_SAME_PLACE * innerWidth * innerHeight) found.set(element, grounds.get(element) ?? groundOf(element));
    }
    grounds = found;
    suspects.clear();
    searchCost = performance.now() - from;
    searched = now;
    return true;
  };
  /** Runs one reading of a drawing, and gives up on a drawing whose readings would slow the page. */
  const spending = <T,>(element: Element, now: number, read: () => T): T => {
    const from = performance.now();
    const result = read();
    const cost = costs.get(element);
    const spent = performance.now() - from;
    if (!cost || now - cost.from > 1000) costs.set(element, { from: now, spent });
    else if ((cost.spent += spent) > CUT_COST_MS) {
      costly.set(element, now);
      unsure(`${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""} changes all the time and is too slow to read in each frame, so its changes were not all judged; the page's other pictures were`);
    }
    return result;
  };
  /** What an element shows now: the same look while it shows the same picture, or none. */
  const lookOf = (element: Element, now: number): CutLook | undefined => {
    const old = looks.get(element);
    const box = visible(element);
    if (box.right - box.left < CUT_SIDE || box.bottom - box.top < CUT_SIDE) return undefined;
    const whole = element.getBoundingClientRect();
    const resting = costly.has(element) && now - costly.get(element)! < CUT_REST_MS;
    // After a rest it is read again and not compared, since what it drew meanwhile was not seen.
    const rested = !resting && costly.delete(element);
    /** Keeps the look with its new print. Each frame is compared with the one before it, so a slow change never adds up to a cut. */
    const keep = (look: CutLook, print: Uint8ClampedArray, skip?: (dot: number) => boolean) => {
      const was = look.print;
      look.print = print;
      if (cutChanged(was, print, skip) < 4) return look;
      if (now - look.came <= 2 * CUT_HELD_MS) {
        look.drift++;
        look.driftSize = Math.max(look.driftSize, cutSize(was, print, skip));
      }
      look.stirred = now;
      return look;
    };
    const fresh = (kind: CutLook["kind"], source: string, print: CutPrint): CutLook =>
      ({ element, kind, source, print, since: now, box, whole, weight: 0, level: old?.level ?? -1, levelSince: old?.levelSince ?? now, came: now, arrived: print, drift: 0, driftSize: 0, stirred: -Infinity, around: [] });
    const kind = pictureKind(element);
    if (kind === "image") {
      const image = element as HTMLImageElement;
      // While another source loads, the picture before it still stands.
      if (!image.complete) return old;
      if (image.naturalWidth === 0) return undefined;
      const source = image.currentSrc || image.src;
      return old?.source === source ? old : { ...fresh("image", source, picturePrint(source, image, getComputedStyle(image).objectFit, whole)), natural: [image.naturalWidth, image.naturalHeight] };
    }
    if (kind === "canvas") {
      if (old && ((!drawn.has(element) && !rested) || resting)) return old;
      const print = spending(element, now, () => readSheet((to) => to.drawImage(element as HTMLCanvasElement, 0, 0, CUT_GRID, CUT_GRID)));
      if (!old) return fresh("canvas", "", print);
      if (!print || !old.print) {
        unsure("a canvas holds pictures from another origin, so what it draws cannot be read");
        return old;
      }
      if (!rested && differs(old.print, print, whole, element)) return fresh("canvas", "", print);
      return keep(old, print);
    }
    if (kind === "svg") {
      if (old && resting) return old;
      const drawing = spending(element, now, () => readDrawing(element, now, old?.drawing));
      if (old?.drawing && drawing === old.drawing) return old;
      const moving = old?.drawing && movingDots(element, now, old.drawing, drawing);
      if (!old?.drawing || (!rested && differs(old.drawing.print, drawing.print, whole, element, moving))) return { ...fresh("svg", "", drawing.print), drawing };
      old.drawing = drawing;
      return keep(old, drawing.print, moving);
    }
    const style = getComputedStyle(element);
    const source = cutBackground(style.backgroundImage);
    if (!source) return undefined;
    if (old?.source === source) return old;
    let next = arriving.get(element);
    if (next?.source !== source) {
      const image = new Image();
      image.onload = () => { reread = Math.max(reread, 2); };
      image.src = source;
      next = { source, image, since: now, stood: old !== undefined };
      arriving.set(element, next);
    }
    if (next.image.complete && next.image.naturalWidth > 0) {
      arriving.delete(element);
      if (!old && next.stood && now - next.since < CUT_REST_MS) unsure(`a background picture took ${Math.round(now - next.since)}ms to read again, so whether it cut in could not be judged`);
      const fit = style.backgroundSize === "cover" || style.backgroundSize === "contain" ? style.backgroundSize : "fill";
      return { ...fresh("background", source, picturePrint(source, next.image, fit, whole)), natural: [next.image.naturalWidth, next.image.naturalHeight] };
    }
    // The page shows nothing there while it loads; a moment of that is still a cut.
    return now - next.since <= CUT_HELD_MS ? old : undefined;
  };

  const opacityOf = (element: Element): number => {
    if (getComputedStyle(element).visibility !== "visible") return 0;
    let opacity = 1;
    for (let node: Element | null = element; node && opacity > 0; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
    return opacity;
  };
  const look = (now: number) => {
    for (const element of [...looks.keys()]) if (!element.isConnected) looks.delete(element);
    for (const element of elements) {
      const next = element.isConnected ? lookOf(element, now) : undefined;
      if (!next) {
        looks.delete(element);
        continue;
      }
      const box = visible(element);
      if (!cutUnmoved(next.box, box)) next.since = now;
      next.box = box;
      const whole = element.getBoundingClientRect();
      next.whole = { left: whole.left, top: whole.top, right: whole.right, bottom: whole.bottom };
      next.weight = opacityOf(element);
      next.around = cutAround(element);
      looks.set(element, next);
    }
    // What stands in front takes from what shows of the pictures behind it.
    const all = [...looks.values()];
    const own = new Map(all.map((each) => [each, each.weight]));
    const solid = new Map<CutLook, number>();
    for (const back of all) for (const front of all) {
      if (front === back || own.get(front)! < 0.05 || cutShared(front.box, back.box) < CUT_SAME_PLACE * cutArea(back.box)) continue;
      if (cutInFront(front.element, back.element) > 0) {
        if (!solid.has(front)) solid.set(front, cutSolid(front.print));
        if (solid.get(front)! >= 0.6) back.weight *= 1 - own.get(front)!;
      }
    }
    for (const each of all) {
      if (Math.abs(each.weight - each.level) <= 0.01) continue;
      each.level = each.weight;
      each.levelSince = now;
    }
  };

  const running = (): { effect: KeyframeEffect; ms: number }[] => typeof document.getAnimations !== "function" ? [] : document.getAnimations().flatMap(({ effect, playState }) => {
    if (!(effect instanceof KeyframeEffect) || !effect.target || playState !== "running") return [];
    const duration = effect.getComputedTiming().duration;
    return [{ effect, ms: typeof duration === "number" ? duration : 0 }];
  });
  /** Whether an animation softens the change from one look to the other. */
  const softened = (before: CutLook, after: CutLook) => running().some(({ effect, ms }) => {
    if (effect.pseudoElement?.startsWith("::view-transition")) return true;
    const element = effect.target!;
    const holds = [before, after].filter((each) => each.around.includes(element)).length;
    // A loop around both pictures, such as a pulse, was there before the change and is no part of it.
    if (holds === 0 || ms < CUT_FADE_MS || (holds === 2 && effect.getComputedTiming().iterations === Infinity) || effect.pseudoElement || /steps\(|step-/.test(String(effect.getTiming().easing))) return false;
    const keyframes = effect.getKeyframes();
    if (keyframes.every((keyframe) => /steps\(|step-/.test(String(keyframe.easing)))) return false;
    const names = new Set(keyframes.flatMap((keyframe) => Object.keys(keyframe)));
    if (keyframes.some((keyframe) => /blur\(|opacity\(/.test(String(keyframe.filter ?? "")))) return true;
    // A tint while a part is pressed hides nothing; a dip to black does.
    const bright = keyframes.map((keyframe) => Number(/brightness\(([\d.]+)/.exec(String(keyframe.filter ?? ""))?.[1] ?? 1));
    if (Math.max(...bright) - Math.min(...bright) >= 0.5) return true;
    if (["clipPath", "maskImage", "maskPosition", "maskSize", "webkitMaskImage", "backgroundImage"].some((key) => names.has(key))) return true;
    // A part that dims as it is pressed hides nothing, so only an opacity that goes most of the way softens a change.
    if (names.has("opacity")) {
      const values = keyframes.flatMap((keyframe) => "opacity" in keyframe ? [Number(keyframe.opacity)] : []);
      if (values.length < 2 || Math.max(...values) - Math.min(...values) >= 0.5) return true;
    }
    // One picture that slides or turns away from the other; a press that scales the box around both is not that.
    return holds === 1 && ["transform", "translate", "scale", "rotate"].some((key) => names.has(key));
  });
  /** Whether something that is no picture stands in front and hides the place, so nobody saw the change. */
  const covered = (after: CutLook) => {
    const { left, top, right, bottom } = after.box;
    const points = [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]].map(([x, y]) => [left + (right - left) * x!, top + (bottom - top) * y!] as const);
    const hidden = new Set<number>();
    for (const element of document.body.querySelectorAll("*")) {
      if (!(element instanceof HTMLElement) || pictureKind(element) || element.contains(after.element)) continue;
      const box = element.getBoundingClientRect();
      const over = points.flatMap(([x, y], index) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom ? [index] : []);
      if (over.length === 0 || colourOf(getComputedStyle(element).backgroundColor)[3]! < 230 || opacityOf(element) < 0.9 || cutInFront(element, after.element) <= 0) continue;
      const seen = visible(element);
      for (const index of over) if (points[index]![0] >= seen.left && points[index]![0] <= seen.right && points[index]![1] >= seen.top && points[index]![1] <= seen.bottom) hidden.add(index);
      if (hidden.size >= 3) return true;
    }
    return false;
  };
  /** What holds words or a control on the screen now, besides its navigation, to tell another page from a picture that changed. */
  const placesNow = (): CutPlace[] => {
    const now: CutPlace[] = [];
    let seen = 0;
    for (const element of document.body?.querySelectorAll("h1, h2, h3, h4, h5, h6, p, a, button, input, select, textarea, label, li, td, th, span, div") ?? []) {
      if (now.length >= CUT_PLACES || seen >= 1500) break;
      seen++;
      if (!element.matches("button, input, select, textarea") && ![...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.nodeValue!.trim())) continue;
      const box = element.getBoundingClientRect();
      if (box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth && !element.closest(CUT_NAVIGATION)) now.push({ left: box.left, top: box.top, right: box.right, bottom: box.bottom, text: (element.textContent ?? "").slice(0, 80), heading: /^H[1-6]$/.test(element.tagName) });
    }
    return now;
  };
  const anotherPage = ({ places: before, from, at }: CutCandidate) => {
    if (before.length < 2) return false;
    const now = placesNow();
    // An app's own word that this is another page: a link followed to another address, or the link it marks as the current page.
    // Then another heading is enough, and other words count too. A picker that notes its item in the address follows no link.
    const told = paged >= from - 1000 && paged <= at + CUT_HELD_MS;
    const kept = before.filter((box) => now.some((other) => cutShared(box, other) >= 0.5 * Math.min(cutArea(box), cutArea(other)) && (!told || box.text === other.text)));
    const headings = before.filter(({ heading }) => heading);
    return kept.length < before.length / 2 || (told && headings.length > 0 && !headings.some((box) => now.some((other) => other.heading && other.text === box.text)));
  };
  const near = (at: number, candidate: CutCandidate) => at >= candidate.from - CUT_HELD_MS && at <= candidate.at + CUT_HELD_MS;
  /** Whether the change is a choice, another tab, a scroll or the page's own colours, all of which change at once. */
  const expected = (candidate: CutCandidate) => {
    const { before } = candidate;
    const after = candidate.steps[0]!.look;
    const panel = after.around.find((node) => node.getAttribute("role") === "tabpanel");
    const photo = [before, after].some(({ kind }) => kind === "image" || kind === "background");
    return near(photo ? darkened : themed, candidate) || (panel !== undefined && (near(tabbed, candidate) || !before.around.includes(panel))) ||
      chosen.some(({ element, at }) => near(at, candidate) && before.around.includes(element) && after.around.includes(element) &&
        cutArea(element.getBoundingClientRect()) <= 4 * cutArea(after.box));
  };

  /**
   * Whether a drag or a wheel was at the place: on its picture, on a part around it that is not much bigger, or on a part beside it that
   * shares a card with it, as a ring's segments do. One elsewhere on the page has nothing to do with it.
   */
  const over = ({ before, steps }: CutCandidate, around: Element[]) => {
    const [target] = around;
    const { around: within, box } = steps[0]!.look;
    if (!target) return false;
    if ([before, ...steps.map(({ look: each }) => each)].some(({ element }) => around.includes(element))) return true;
    if (within.includes(target) && cutArea(target.getBoundingClientRect()) <= 4 * cutArea(box)) return true;
    const card = around.find((node) => within.includes(node));
    const size = card && !card.matches("html, body, main, [role=main]") ? cutArea(card.getBoundingClientRect()) : 0;
    return size > 0 && size <= CUT_CARD * cutArea(box) && size <= CUT_PAGE * innerWidth * innerHeight;
  };
  /**
   * Whether a person stepped through the pictures: with a drag or a wheel at them, which coasts on when they let go, or because
   * the page drew nearly each one while it handled something they did, wherever they did it. What they do while a drawing plays
   * by itself draws none of its pictures, however often they do it and whatever else the page changes in reply.
   */
  const stepped = (candidate: CutCandidate) => {
    const { steps } = candidate;
    const [first, last] = [steps[0]!.at, steps.at(-1)!.at];
    const known = new Map<Element | undefined, boolean>();
    let drawnBy = 0;
    for (const { at, around } of drags) {
      if (at < first - 2 * CUT_HELD_MS || at > last + CUT_HELD_MS) continue;
      if (!known.has(around[0])) known.set(around[0], over(candidate, around));
      if (!known.get(around[0])) continue;
      if (at <= first + CUT_HELD_MS) return true;
      drawnBy++;
    }
    if (drawnBy >= steps.length / 2) return true;
    // A frame can carry an earlier time than what led to it.
    const answered = steps.filter(({ look: { kind, element: picture, around }, at }, index) => {
      const from = index > 0 ? steps[index - 1]!.at : at - 2 * CUT_HELD_MS;
      let answer = false;
      for (const change of changes) {
        if (change.at <= from || change.at >= at + 34) continue;
        const own = picture.contains(change.element);
        if (!own && (!around.includes(change.element) || change.element.matches("html, body, main, [role=main]"))) continue;
        // Drawn by the page itself too, it plays, and what the page did in reply was something else.
        if (!change.answer && (own || change.added)) return false;
        // A class around a drawing can show another in it, but never changes what a canvas holds.
        if (change.answer && (own || change.added || kind !== "canvas")) answer = true;
      }
      return answer;
    });
    return answered.length >= 0.75 * steps.length;
  };
  /** Whether a change came so soon after the one before it that the two are one movement. What a person steps through moves only when it changes in nearly every frame. */
  const follows = ({ steps }: CutCandidate, index: number, ms: number, person: boolean) => {
    const [step, previous] = [steps[index]!, steps[index - 1]!];
    return person ? step.frame - previous.frame <= 2 : step.at - previous.at <= ms;
  };
  /** How big the biggest change after the first was, next to the first. */
  const later = ({ steps }: CutCandidate) =>
    Math.max(...steps.map(({ look, size }, index) => Math.max(look.driftSize, index > 0 ? size : 0))) / Math.max(1, steps[0]!.size);
  /** Whether a drawing became another scene that then only moves a little, as one that bobs or pans does: that scene stands, though it is never still. */
  const stirs = (candidate: CutCandidate) => candidate.steps.length > 1 && candidate.steps.every(({ look: { kind } }) => kind === "canvas" || kind === "svg") && later(candidate) < CUT_SLIDES;
  /** Whether a place plays, as a canvas or a flip-book does, and no person stepped through its pictures. */
  const plays = (candidate: CutCandidate, person: boolean) => {
    const { steps } = candidate;
    if (steps.length <= 3) return false;
    if (stirs(candidate)) return false;
    if (steps.filter((_, index) => index > 0 && follows(candidate, index, CUT_HELD_MS, person)).length > steps.length / 2) return true;
    return steps.some(({ look: { kind } }) => kind === "canvas" || kind === "svg") && !person;
  };
  /**
   * Whether a drawing went on changing from frame to frame after its first change, as one that slides or turns by script does.
   * Its later changes are of the first one's size and lead away from it: a scene that cut in and then bobs is a cut.
   */
  const slides = (candidate: CutCandidate, person: boolean) => {
    const { before, at, steps } = candidate;
    const { look: first, size } = steps[0]!;
    if ((first.kind !== "canvas" && first.kind !== "svg") || at - before.stirred <= CUT_HELD_MS) return false;
    if (steps.some((_, index) => index > 0 && !follows(candidate, index, CUT_GAP_MS, person))) return false;
    if (steps.length + steps.reduce((sum, { look: { drift } }) => sum + drift, 0) < 3) return false;
    return later(candidate) >= CUT_SLIDES && cutSize(first.arrived, steps.at(-1)!.look.print) >= CUT_SLIDES * size;
  };
  /** The pictures other than the first that stood for a moment, in turn. */
  const stoodIn = ({ before, steps }: CutCandidate, now: number) => steps.filter(({ look: each, at }, index) => (steps[index + 1]?.at ?? now) - at >= CUT_HELD_MS && !samePicture(before, each)).map(({ look: each }) => each);
  /** A busy machine can hold up a fade: what stood only while no frame came may be a moment of one. A fade changes from frame to frame, so what two frames in turn showed unchanged did stand; a drawing that never rests is judged once enough frames have come. */
  const heldUp = ({ unseen, still, calm }: CutStep) => unseen > 0 && still < 2 && calm < 20;
  const samePicture = (one: CutLook, other: CutLook) => one.source !== "" ? one.source === other.source : other.source === "" && !!one.print && !!other.print && !differs(one.print, other.print, one.whole, other.element);
  const judge = (candidate: CutCandidate, end: CutLook, now: number) => {
    // A round trip through several pictures ends where it began, and cut all the same.
    const through = samePicture(candidate.before, end) ? stoodIn(candidate, now) : [];
    const after = through.length > 1 ? through.at(-1)! : end;
    const { before, gap, steps } = candidate;
    if (candidate.excused || expected(candidate)) return;
    const person = stepped(candidate);
    if (slides(candidate, person)) return;
    if (plays(candidate, person)) {
      playing.push({ box: after.box, at: steps.at(-1)!.at });
      return;
    }
    if (reported.some((box) => cutSamePlace(box, after.box))) return;
    const [a, b] = [before.print, after.print];
    if (before.source === after.source && before.source !== "") return;
    let doubt = "";
    if (a && b) {
      // A part that blinks is off half the time, and its scene is no blank place then.
      if (cutSolid(b, 25) < 0.02 || [before, after].some(({ drawing, print }) => cutEven(drawing?.full ?? print!)) || !differs(a, b, after.whole, after.element) || cutMarks(before, after) || cutMoved(a, b)) return;
      const [size, next] = [before.natural, after.natural];
      if (next && ((size && (size[0] !== next[0] || size[1] !== next[1])) || cutDetail(a) < 0.7 * cutDetail(b)) && cutSamePhoto(a, b)) return;
      if (after.natural && cutPlaceholder(a) && !cutPlaceholder(b)) return;
      // What each picture drew as it came counts too: a quick fade's first frame goes most of the way, and the rest only drifts.
      const grounds = groundsOf(after.element);
      // One that stood for a moment on the way was a picture of its own.
      const between = ({ look: { arrived, print } }: CutStep) => [arrived, print].some((each) => each && each !== b && (cutBlend(a, each, b, grounds) || cutCrossfade(a, each, b)));
      const stood = ({ look: { stirred }, at }: CutStep, index: number) => (steps[index + 1]?.at ?? Infinity) - Math.max(at, stirred);
      const passing = steps.filter((step, index) => step.look.drift > 0 || stood(step, index) < CUT_HELD_MS || index === steps.length - 1);
      if (passing.some(between)) return;
      const held = steps.find((step) => heldUp(step) && (step.look === after || between(step)));
      if (held) doubt = `a picture stood for ${Math.round(held.unseen)}ms without a frame on the way to another, so a fade that was held up could not be told from a cut`;
      // An outline or a badge that arrives over a picture leaves it standing.
      if (cutSolid(b) < CUT_SAME_PLACE && before.element.isConnected && looks.get(before.element) === before && opacityOf(before.element) >= 0.9) return;
    } else if (a && after.natural && (cutSolid(a, 25) < 0.02 || cutEven(a) || cutPlaceholder(a))) return;
    else doubt = "a picture from another origin became one with another address in one frame, and their pixels cannot be read to tell whether it is another picture: load them with crossorigin, from a server that allows it, to have the change judged";
    if (anotherPage(candidate)) return;
    if (!doubt && gap > CUT_GAP_MS) doubt = `a picture changed to another across ${Math.round(gap)}ms without a frame, in which a short fade could have played unseen`;
    if (doubt) {
      unsure(doubt);
      return;
    }
    reported.push(after.box);
    found(after.element, `a picture of ${Math.round(after.box.right - after.box.left)} by ${Math.round(after.box.bottom - after.box.top)}px changed to another in one frame, with nothing between them: fade between the two`);
  };

  const compare = (now: number, gap: number) => {
    const all = [...looks.values()];
    const steady = (each: CutLook) => now - each.levelSince >= CUT_HELD_MS || [...constant].some(([other, weight]) => Math.abs(weight - each.weight) <= 0.03 && cutSamePlace(other.box, each.box));
    // A part that is always a little clear shows in full at that; one whose weight is on its way somewhere fades.
    const shows = (each: CutLook) => each.weight >= 0.9 || (each.weight >= 0.3 && steady(each));
    const full = new Map(all.filter(shows).map((each) => [each, each.weight]));
    const partial = all.filter((each) => each.weight > 0.1 && !full.has(each) && !steady(each));
    const waiting = (box: CutBox) => candidates.some(({ before, steps }) => cutSamePlace(before.box, box) || cutSamePlace(steps[0]!.look.box, box));
    for (const each of full.keys()) if (!standing.has(each)) each.since = now;
    for (const each of standing.keys()) {
      if (full.has(each) || last - each.since < CUT_HELD_MS || waiting(each.box)) continue;
      const played = playing.find(({ box }) => cutSamePlace(box, each.box));
      if (played) played.at = now;
      else leaving.push({ look: each, at: last, gap, standing, places });
    }
    leaving = leaving.filter((left) => {
      if (partial.some((each) => cutSamePlace(each.box, left.look.box))) return false;
      left.gap = Math.max(left.gap, gap);
      const after = [...full.keys()].find((each) => !left.standing.has(each) && cutSamePlace(each.box, left.look.box));
      if (!after) return now - left.at <= CUT_HELD_MS;
      const before = left.look;
      // A picture that came from, or went to, another place was moved: a list that reorders, a slide, a reused row.
      const moved = (one: CutLook, then: Iterable<CutLook>, later: Iterable<CutLook>) =>
        [...then].some((each) => !cutSamePlace(each.box, one.box) && samePicture(one, each) && ![...later].some((other) => cutSamePlace(other.box, each.box) && samePicture(other, each)));
      const scroll = scrolled && now - scrolled.at < 2 * CUT_HELD_MS && (scrolled.target === document || after.around.includes(scrolled.target as Element));
      candidates.push({ before, at: now, seen: performance.now(), from: left.at, gap: left.gap, steps: [{ look: after, at: now, unseen: 0, still: 0, calm: 0, frame: 0, size: cutSize(before.print, after.arrived) }], standing: left.standing, places: left.places, frames: 0,
        excused: !!scroll || moved(after, left.standing.keys(), full.keys()) || moved(before, full.keys(), left.standing.keys()) || covered(after) || softened(before, after) });
      return false;
    });
    candidates = candidates.filter((candidate) => {
      const { before, steps } = candidate;
      const step = steps.at(-1)!;
      const current = step.look;
      candidate.frames++;
      if (step.at !== now) {
        step.still = current.stirred === now || !full.has(current) ? 0 : step.still + 1;
        step.calm = gap > CUT_GAP_MS ? 0 : step.calm + 1;
        if (gap > CUT_GAP_MS) step.unseen = Math.max(step.unseen, gap);
      }
      // An animation the change started may begin a frame after it.
      if (candidate.frames === 2 && softened(before, current)) return false;
      if (full.has(current)) return true;
      const next = [...full.keys()].find((each) => (each === before || !candidate.standing.has(each)) && (cutSamePlace(each.box, before.box) || cutSamePlace(each.box, steps[0]!.look.box)));
      if (next) {
        steps.push({ look: next, at: now, unseen: 0, still: 0, calm: 0, frame: candidate.frames, size: cutSize(current.print, next.arrived) });
        if (now - candidate.at <= CUT_HELD_MS) candidate.gap = Math.max(candidate.gap, gap);
        return true;
      }
      return partial.some((each) => cutSamePlace(each.box, current.box)) && now - candidate.at <= CUT_HELD_MS;
    });
    standing = full;
    constant = new Map(all.filter((each) => now - each.levelSince >= CUT_HELD_MS).map((each) => [each, each.weight]));
  };

  const settle = (now: number) => {
    candidates = candidates.filter((candidate) => {
      const { steps, at, seen } = candidate;
      // A picture shown while a press lasts may go back when it ends; one stepped through others by a drag will not.
      if ([...down.values()].some(({ began }) => began <= seen)) {
        const stood = stoodIn(candidate, now);
        // Long enough to tell a drawing that plays meanwhile from one the drag steps.
        if (stood.length > 1 && now - at >= CUT_SETTLE_MS) {
          judge(candidate, stood.at(-1)!, now);
          return false;
        }
        if (now - at < CUT_PRESS_MS) return true;
        if (!candidate.long) unsure(`a picture changed during a press that lasted over ${CUT_PRESS_MS / 1000} seconds, so whether it goes back when the press ends could not be judged`);
        // It is watched until the press ends, so the picture that comes back then is no cut either.
        candidate.long = true;
        return true;
      }
      if (released && released.began <= seen && now - released.at < 2 * CUT_HELD_MS) return true;
      if (candidate.long) return false;
      if (now - at < CUT_SETTLE_MS) return true;
      if (now - steps.at(-1)!.at < CUT_HELD_MS && now - at < 2 * CUT_SETTLE_MS) return true;
      // Counted in frames, since one long gap can use up the time by itself.
      if (heldUp(steps.at(-1)!) && candidate.frames < 40) return true;
      const stood = stirs(candidate) ? steps.at(-1) : steps.findLast((step, index) => (steps[index + 1]?.at ?? now) - step.at >= CUT_HELD_MS);
      if (stood) judge(candidate, stood.look, now);
      return false;
    });
    playing = playing.filter(({ at }) => now - at < CUT_SETTLE_MS);
    while (chosen.length > 0 && now - chosen[0]!.at > 2 * CUT_SETTLE_MS) chosen.shift();
    for (const past of [drags, changes]) {
      const kept = past.findIndex(({ at }) => now - at <= CUT_PRESS_MS + 4 * CUT_SETTLE_MS);
      if (kept !== 0) past.splice(0, kept < 0 ? past.length : kept);
    }
  };

  // A change of the page shows in the next frame; what it starts, and a style that follows a press, in the one after.
  const stir = () => { rescan = 2; reread = 2; };
  const watcher = typeof MutationObserver === "function" ? new MutationObserver((records) => {
    stir();
    const now = performance.now();
    for (const { type, target, attributeName, addedNodes } of records) {
      if (attributeName === "class" || attributeName === "style") suspects.add(target as Element);
      const drawing = target instanceof Element ? target.closest("svg") : null;
      if (drawing) changed(drawing);
      else {
        if (type !== "childList" && target instanceof Element) changed(target);
        for (const node of addedNodes) if (node instanceof Element) changed(node, true);
      }
      for (const node of addedNodes) if (node instanceof Element) for (const element of [node, ...[...node.querySelectorAll("*")].slice(0, 200)]) suspects.add(element);
      if (type !== "attributes" || !(target instanceof Element)) continue;
      if (target instanceof HTMLCanvasElement) drawn.add(target);
      if (attributeName === "aria-selected" && target.getAttribute("role") === "tab") tabbed = now;
      if (attributeName === "aria-current" && target.getAttribute("aria-current") === "page") paged = now;
      if (CUT_CHOSEN.includes(attributeName!) || (attributeName === "data-state" && /^(un)?checked$|^o(n|ff)$/.test(target.getAttribute("data-state") ?? ""))) chosen.push({ element: target, at: now });
    }
  }) : undefined;
  const scroll = (event: Event) => {
    if (event.target instanceof Node) scrolled = { target: event.target, at: performance.now() };
    stir();
  };
  // The box, dot or card a person picks is drawn as picked at once; a picture that shows what they picked is not part of it.
  const change = (event: Event) => {
    if (event.target instanceof HTMLInputElement && /^(checkbox|radio)$/.test(event.target.type)) {
      for (const element of [event.target, event.target.closest("label"), ...event.target.labels ?? []]) if (element) chosen.push({ element, at: performance.now() });
    }
    stir();
  };
  /** Whether an event is a person writing, which holds no picture up. */
  const writes = ({ target }: Event) => target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable) ||
    (target instanceof HTMLInputElement && /^(text|search|email|url|tel|password)$/.test(target.type));
  const press = (event: Event) => {
    const now = performance.now();
    const name = event instanceof KeyboardEvent ? `key ${event.code}` : event instanceof PointerEvent ? `pointer ${event.pointerId}` : "";
    if (event.type === "keydown" && writes(event)) {
      stir();
      return;
    }
    if (event.type === "pointerdown" || event.type === "keydown") {
      const [x, y] = event instanceof PointerEvent ? [event.clientX, event.clientY] : [0, 0];
      if (!down.has(name)) down.set(name, { began: now, x, y, around: event.target instanceof Element ? cutAround(event.target) : [], drags: false });
    } else {
      const ended = event.type === "blur" ? [...down.keys()] : [name];
      for (const each of ended) {
        const held = down.get(each);
        if (held) released = { began: held.began, at: now };
        down.delete(each);
      }
    }
    stir();
  };
  const drag = (event: Event) => {
    const at = performance.now();
    if (event instanceof PointerEvent) {
      const held = down.get(`pointer ${event.pointerId}`);
      // A slider's picture follows its value and never coasts, so the page's answers tell whether it stepped one.
      if (!held || held.around[0]?.matches("input")) return;
      // A finger that only trembles as it presses drags nothing.
      held.drags ||= Math.hypot(event.clientX - held.x, event.clientY - held.y) >= CUT_DRAG;
      if (held.drags) drags.push({ at, around: held.around });
    } else drags.push({ at, around: event.target instanceof Element ? cutAround(event.target) : [] });
  };
  /** The page has handled an event once its last listener ran, and the microtasks in which a framework draws. */
  const answered = () => {
    const mine = turn;
    let hops = 10;
    const hop = () => {
      if (turn !== mine) return;
      if (hops-- > 0) queueMicrotask(hop);
      else answering = false;
    };
    queueMicrotask(hop);
  };
  const ask = ({ type }: Event) => {
    answering = true;
    const mine = ++turn;
    // Put last again, after any listener the page has added since.
    removeEventListener(type, answered);
    addEventListener(type, answered, { passive: true });
    // For an event that something stops on its way up.
    cutSetTimeout(() => { if (turn === mine) answering = false; });
  };
  const follow = (event: Event) => {
    if (event.type === "popstate" || (event.target instanceof Element && event.target.closest("a[href]"))) linked = performance.now();
  };
  const steers = ["pointermove", "wheel"];
  const deeds = ["pointerdown", "pointermove", "pointerup", "click", "wheel", "keydown", "keyup", "input", "change"];
  const presses = ["pointerdown", "pointerup", "pointercancel", "keydown", "keyup"];
  const signs = ["load", "pointerover", "focusin", "focusout", "click", "transitionend", "animationend"];
  const draws = typeof CanvasRenderingContext2D === "undefined" ? undefined : CanvasRenderingContext2D.prototype as unknown as Record<string, unknown>;
  const restore: (() => void)[] = [];
  watcher?.observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  for (const type of signs) document.addEventListener(type, stir, { capture: true, passive: true });
  for (const type of presses) document.addEventListener(type, press, { capture: true, passive: true });
  for (const type of steers) document.addEventListener(type, drag, { capture: true, passive: true });
  for (const type of deeds) addEventListener(type, ask, { capture: true, passive: true });
  document.addEventListener("click", follow, true);
  addEventListener("popstate", follow);
  addEventListener("blur", press);
  document.addEventListener("scroll", scroll, { capture: true, passive: true });
  document.addEventListener("change", change, true);
  addEventListener("resize", stir);
  // A canvas is read only in a frame it was drawn in, since reading one costs the page time.
  for (const method of CUT_DRAWS) {
    const original = draws?.[method];
    if (!draws || typeof original !== "function") continue;
    const wrapped = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      if (this.canvas instanceof HTMLCanvasElement) {
        drawn.add(this.canvas);
        changed(this.canvas);
      }
      return (original as (...rest: unknown[]) => unknown).apply(this, args);
    };
    draws[method] = wrapped;
    restore.push(() => { if (draws[method] === wrapped) draws[method] = original; });
  }

  // Judged as it stands, a change that might go back or go on would be a guess.
  const abandon = (reason: string) => {
    if (candidates.some((candidate) => !candidate.excused && !expected(candidate))) unsure(reason);
    candidates = [];
    leaving = [];
  };

  return {
    /** Looks at the page in an animation frame that began at `now`. */
    frame(now: number) {
      // A frame that waited for a busy page can carry the time it was due, so the clock is read too.
      const read = performance.now();
      const gap = last === 0 ? 0 : Math.max(now - last, read - clock);
      clock = read;
      let moves = false;
      for (const { effect } of running()) {
        const target = effect.target!;
        const svg = target.closest("svg");
        const loop = effect.getComputedTiming().iterations === Infinity;
        if (svg && svg !== target) noteMover(target, now, { loop, paints: effect.getKeyframes().some((keyframe) => ["fill", "stroke", "d", "visibility", "display", "color"].some((name) => name in keyframe)), fades: effect.getKeyframes().some((keyframe) => "opacity" in keyframe) });
        if (elements.some((element) => target.contains(element) || element.contains(target))) moves = true;
      }
      for (const element of elements) {
        if (!(element instanceof SVGSVGElement)) continue;
        for (const animation of element.querySelectorAll("animate, animateTransform, animateMotion, set")) {
          const name = (animation.getAttribute("href") ?? animation.getAttribute("xlink:href"))?.slice(1);
          const target = name ? document.getElementById(name) : animation.parentElement;
          if (target) noteMover(target, now, { loop: true, paints: !/^(transform|opacity)$/.test(animation.getAttribute("attributeName") ?? "transform"), fades: animation.getAttribute("attributeName") === "opacity" });
          moves = true;
        }
      }
      for (const [element, { at }] of movers) if (now - at > 2 * CUT_HELD_MS) movers.delete(element);
      if (moves) reread = Math.max(reread, 2);
      if (drawn.size > 0) reread = Math.max(reread, 1);
      if (location.pathname + location.hash !== address) {
        const [was, is] = [address.split("#"), location.hash];
        address = location.pathname + is;
        if (now - linked < 1000 && (was[0] !== location.pathname || is.startsWith("#/"))) paged = now;
      }
      if (rescan > 0 || reread > 0) {
        quietSince = now;
        placesDue = true;
        if (rescan > 0 && collect(now)) rescan--;
        for (const [element, ground] of grounds) {
          const colour = groundOf(element);
          if (colour === ground) continue;
          grounds.set(element, colour);
          // A ground that is always on its way to another colour is no change of theme.
          if (now - (grounded.get(element) ?? -Infinity) >= CUT_HELD_MS) {
            themed = now;
            if (Math.abs(lightness(colour) - lightness(ground)) > 96) darkened = now;
          }
          grounded.set(element, now);
        }
        look(now);
        reread--;
      } else if (placesDue && now - quietSince >= CUT_HELD_MS) {
        placesDue = false;
        places = elements.length > 0 ? placesNow() : [];
      }
      compare(now, gap);
      settle(now);
      drawn.clear();
      last = now;
    },
    /** Whether a change is still being judged, so the page is not at rest yet. */
    judging: () => leaving.length > 0 || candidates.some(({ long }) => !long),
    /** Starts afresh: the page is about to be drawn again, or moved, by the test and not by the app. */
    forget() {
      abandon("a picture changed just before the test drew the page afresh: wait for the page to come to rest first");
      looks.clear();
      standing = new Map();
      stir();
    },
    stop() {
      abandon("a picture changed just before the watch stopped: wait for the page to come to rest first");
      watcher?.disconnect();
      for (const type of signs) document.removeEventListener(type, stir, true);
      for (const type of presses) document.removeEventListener(type, press, true);
      for (const type of steers) document.removeEventListener(type, drag, true);
      for (const type of deeds) {
        removeEventListener(type, ask, true);
        removeEventListener(type, answered);
      }
      document.removeEventListener("click", follow, true);
      removeEventListener("popstate", follow);
      removeEventListener("blur", press);
      document.removeEventListener("scroll", scroll, true);
      document.removeEventListener("change", change, true);
      removeEventListener("resize", stir);
      for (const undo of restore) undo();
    },
  };
}
