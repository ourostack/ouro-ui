// A picture that hard cuts to another: one picture stands still in a place, and from one frame to the next another stands there
// and stays. Words, a selection, another tab or page and a page's own colours change at once, as they should; a picture that
// fades, slides or arrives over a blank place has its motion or needs none.

interface CutBox { left: number; top: number; right: number; bottom: number }
/** A picture as 32 by 32 dots of RGBA; null when its pixels cannot be read (another origin's image). */
type CutPrint = Uint8ClampedArray | null;
/** One picture an element shows; another source, drawing or background in the same element is another. */
interface CutLook {
  element: Element;
  kind: "image" | "canvas" | "svg" | "background";
  source: string;
  print?: CutPrint | undefined;
  /** Its own width and height in pixels, to tell another size of a photo from another photo. */
  natural?: [number, number] | undefined;
  image?: HTMLImageElement | undefined;
  /** Since when it has stood in full, unmoved. */
  since: number;
  box: CutBox;
  whole: CutBox;
  weight: number;
  /** The elements around it, kept for when it has left the page. */
  around: Element[];
}
interface CutLeaving { look: CutLook; at: number; gap: number; standing: Set<CutLook>; places: CutBox[] }
interface CutCandidate {
  before: CutLook;
  after: CutLook;
  at: number;
  from: number;
  gap: number;
  /** The looks the place has shown since the cut, in turn. */
  shown: CutLook[];
  places: CutBox[];
  excused: boolean;
  frames: number;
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
const CUT_GRID = 32;
/** Two boxes share a place when they overlap by this much of the larger. */
const CUT_SAME_PLACE = 0.6;
/** How many of a page's other places are compared to tell another page from a picture that changed. */
const CUT_PLACES = 60;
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

/** A dot's colour over white, as a part that is clear shows a light page. */
const cutDot = (print: Uint8ClampedArray, dot: number): [number, number, number] => {
  const alpha = print[dot * 4 + 3]! / 255;
  return [0, 1, 2].map((channel) => print[dot * 4 + channel]! * alpha + 255 * (1 - alpha)) as [number, number, number];
};
const cutApart = (a: readonly number[], b: readonly number[]) => Math.max(Math.abs(a[0]! - b[0]!), Math.abs(a[1]! - b[1]!), Math.abs(a[2]! - b[2]!));

/** Whether two prints differ over a part big enough to be another picture, in a picture drawn at `box`. */
function cutDiffers(a: Uint8ClampedArray, b: Uint8ClampedArray, box: CutBox): boolean {
  const width = (box.right - box.left) / CUT_GRID;
  const height = (box.bottom - box.top) / CUT_GRID;
  let dots = 0;
  let [left, top, right, bottom] = [CUT_GRID, CUT_GRID, -1, -1];
  for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) {
    if (cutApart(cutDot(a, dot), cutDot(b, dot)) <= 24) continue;
    dots++;
    const [x, y] = [dot % CUT_GRID, Math.floor(dot / CUT_GRID)];
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  }
  // A dot's width is allowed for, since a grid's edge falls inside a dot.
  return dots * width * height >= CUT_AREA && (right - left + 2) * width >= CUT_SIDE && (bottom - top + 2) * height >= CUT_SIDE;
}

/** Whether two prints are one photo at two sizes or sharpnesses: alike once averaged over 8 by 8 parts. */
function cutSamePhoto(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  let apart = 0;
  const step = CUT_GRID / 8;
  for (let part = 0; part < 64; part++) {
    const sums = [[0, 0, 0], [0, 0, 0]];
    for (let inner = 0; inner < step * step; inner++) {
      const dot = (Math.floor(part / 8) * step + Math.floor(inner / step)) * CUT_GRID + (part % 8) * step + inner % step;
      [a, b].forEach((print, index) => cutDot(print, dot).forEach((value, channel) => { sums[index]![channel]! += value / (step * step); }));
    }
    apart += cutApart(sums[0]!, sums[1]!) / 64;
  }
  return apart < 16;
}

/** A print's colours in coarse steps, the most common first, each with its share of the dots. */
function cutColours(print: Uint8ClampedArray): { colour: number[]; share: number }[] {
  const found = new Map<number, { colour: number[]; share: number }>();
  for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) {
    const colour = cutDot(print, dot);
    const key = colour.reduce((sum, value) => sum * 8 + Math.min(7, Math.floor(value / 32)), 0);
    const entry = found.get(key) ?? { colour, share: 0 };
    entry.share += 1 / (CUT_GRID * CUT_GRID);
    found.set(key, entry);
  }
  return [...found.values()].sort((a, b) => b.share - a.share);
}
/** Whether a print is nearly one even colour, as a blank place or a skeleton is. */
function cutEven(print: Uint8ClampedArray): boolean {
  const main = cutColours(print)[0]!.colour;
  let away = 0;
  for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) if (cutApart(cutDot(print, dot), main) > 48) away++;
  return away < 0.1 * CUT_GRID * CUT_GRID;
}
/** Whether a print is a grey drawing of three tones or fewer, as the figure that holds a photo's place is. */
function cutPlaceholder(print: Uint8ClampedArray): boolean {
  const tones = cutColours(print).filter(({ share }) => share >= 0.02);
  return tones.length <= 3 && tones.every(({ colour }) => Math.max(...colour) - Math.min(...colour) <= 24);
}
/** The share of a print that hides what is behind it. */
function cutSolid(print: CutPrint | undefined): number {
  if (!print) return 1;
  let solid = 0;
  for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) if (print[dot * 4 + 3]! >= 230) solid++;
  return solid / (CUT_GRID * CUT_GRID);
}
/** Whether `middle` is a blend of two prints, most of what changed standing between them, and not part one and part the other. */
function cutBlend(a: Uint8ClampedArray, middle: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  let changed = 0;
  let between = 0;
  for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) {
    const [from, at, to] = [cutDot(a, dot), cutDot(middle, dot), cutDot(b, dot)];
    if (cutApart(from, to) <= 48) continue;
    changed++;
    if (cutApart(from, at) > 12 && cutApart(at, to) > 12) between++;
  }
  return changed > 0 && between >= changed / 2;
}

/** Which of two elements is drawn in front, from their stacking order: over 0 when `a` is. */
function cutInFront(a: Element, b: Element): number {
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
  const arriving = new WeakMap<Element, CutLook>();
  const signatures = new WeakMap<Element, string>();
  const drawn = new Set<Element>();
  const stirring = new WeakSet<Element>();
  const chosen: { element: Element; at: number }[] = [];
  const reported: CutBox[] = [];
  let leaving: CutLeaving[] = [];
  let candidates: CutCandidate[] = [];
  let elements: Element[] = [];
  let standing = new Set<CutLook>();
  let places: CutBox[] = [];
  let placesDue = true;
  // Frames left in which the page may have changed: 2 looks at its elements again, 1 only at the pictures already found.
  let rescan = 3;
  let reread = 3;
  let last = 0;
  let quietSince = 0;
  let scrolled: { target: Node; at: number } | undefined;
  let tabbed = -Infinity;
  let themed = -Infinity;
  let theme = "";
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
  /** A colour that stands for a paint or a picture inside a drawing, which has no one colour: the same name gives the same one. */
  const standIn = (text: string): number[] => {
    let hash = 7;
    for (let index = 0; index < text.length; index++) hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
    return [hash & 255, (hash >> 8) & 255, (hash >> 16) & 255, 255];
  };
  const shapesOf = (svg: Element) => [...svg.querySelectorAll(CUT_SHAPES)].filter((shape) => !shape.closest("defs, clipPath, mask, symbol, marker, pattern")).slice(0, 200);
  const signatureOf = (svg: Element) => svg.innerHTML + shapesOf(svg).map((shape) => {
    const style = getComputedStyle(shape);
    return `${style.fill}/${style.stroke}/${style.opacity}/${style.display}/${style.visibility}`;
  }).join("|");
  /** An SVG drawing's print, from its shapes' geometry and colours: drawing it as an image would lose the page's styles. */
  const drawingPrint = (svg: Element): CutPrint => {
    const frame = svg.getBoundingClientRect();
    const print = new Uint8ClampedArray(CUT_GRID * CUT_GRID * 4);
    if (frame.width === 0 || frame.height === 0) return print;
    for (const shape of shapesOf(svg)) {
      const style = getComputedStyle(shape);
      let clear = 1;
      for (let node: Element | null = shape; node && node !== svg; node = node.parentElement) clear *= Number(getComputedStyle(node).opacity);
      if (clear < 0.05 || style.visibility !== "visible" || style.display === "none") continue;
      const box = shape.getBoundingClientRect();
      const matrix = shape instanceof SVGGeometryElement ? shape.getScreenCTM()?.inverse() : undefined;
      const paint = (value: string, opacity: string) => {
        if (value === "none") return undefined;
        const colour = value.startsWith("url(") || value.startsWith("context-") ? standIn(value) : colourOf(value);
        return [colour[0]!, colour[1]!, colour[2]!, colour[3]! * Number(opacity) * clear];
      };
      const [fill, stroke] = [paint(style.fill, style.fillOpacity), paint(style.stroke, style.strokeOpacity)];
      const whole = matrix ? undefined : standIn(shape.getAttribute("href") ?? shape.getAttribute("xlink:href") ?? "");
      const slack = stroke ? Number.parseFloat(style.strokeWidth) || 0 : 0;
      for (let dot = 0; dot < CUT_GRID * CUT_GRID; dot++) {
        const x = frame.left + (dot % CUT_GRID + 0.5) / CUT_GRID * frame.width;
        const y = frame.top + (Math.floor(dot / CUT_GRID) + 0.5) / CUT_GRID * frame.height;
        if (x < box.left - slack || x > box.right + slack || y < box.top - slack || y > box.bottom + slack) continue;
        let colour = whole;
        if (matrix) {
          const point = new DOMPoint(x, y).matrixTransform(matrix);
          const geometry = shape as SVGGeometryElement;
          colour = stroke && geometry.isPointInStroke(point) ? stroke : fill && geometry.isPointInFill(point) ? fill : undefined;
        }
        if (!colour) continue;
        const over = colour[3]! / 255;
        const under = print[dot * 4 + 3]! / 255 * (1 - over);
        const alpha = over + under;
        for (let channel = 0; channel < 3; channel++) print[dot * 4 + channel] = alpha === 0 ? 0 : (colour[channel]! * over + print[dot * 4 + channel]! * under) / alpha;
        print[dot * 4 + 3] = alpha * 255;
      }
    }
    return print;
  };
  /** An image's print as its element draws it: `object-fit` leaves clear bands or cuts its edges. */
  const imagePrint = (image: HTMLImageElement, fit: string, box: CutBox): CutPrint => readSheet((to) => {
    const [width, height] = [Math.max(1, box.right - box.left), Math.max(1, box.bottom - box.top)];
    const [own, tall] = [image.naturalWidth || width, image.naturalHeight || height];
    const contain = Math.min(width / own, height / tall);
    const scale = fit === "contain" ? contain : fit === "cover" ? Math.max(width / own, height / tall) : fit === "none" ? 1 : fit === "scale-down" ? Math.min(1, contain) : undefined;
    const [wide, high] = scale === undefined ? [CUT_GRID, CUT_GRID] : [own * scale / width * CUT_GRID, tall * scale / height * CUT_GRID];
    to.drawImage(image, (CUT_GRID - wide) / 2, (CUT_GRID - high) / 2, wide, high);
  });
  const printOf = (look: CutLook): CutPrint => {
    if (look.kind === "svg") return drawingPrint(look.element);
    if (look.kind === "canvas") return readSheet((to) => to.drawImage(look.element as HTMLCanvasElement, 0, 0, CUT_GRID, CUT_GRID));
    const style = getComputedStyle(look.element);
    if (look.kind === "image") return imagePrint(look.element as HTMLImageElement, style.objectFit, look.whole);
    return look.image ? imagePrint(look.image, style.backgroundSize === "cover" || style.backgroundSize === "contain" ? style.backgroundSize : "fill", look.whole) : null;
  };

  const pictureKind = (element: Element): CutLook["kind"] | undefined =>
    element instanceof HTMLImageElement ? "image" : element instanceof HTMLCanvasElement ? "canvas" : element instanceof SVGSVGElement ? "svg" : undefined;
  const collect = () => {
    elements = [];
    for (const element of document.body?.querySelectorAll("*") ?? []) {
      const kind = pictureKind(element);
      if (kind) {
        if (kind !== "svg" || !element.parentElement?.closest("svg")) elements.push(element);
      } else if (element instanceof HTMLElement && element.offsetWidth >= CUT_SIDE && element.offsetHeight >= CUT_SIDE && (looks.has(element) || cutBackground(getComputedStyle(element).backgroundImage))) elements.push(element);
    }
  };
  /** What an element shows now: the same look while it shows the same picture, or none. */
  const lookOf = (element: Element, now: number): CutLook | undefined => {
    const old = looks.get(element);
    const box = visible(element);
    if (box.right - box.left < CUT_SIDE || box.bottom - box.top < CUT_SIDE) return undefined;
    const fresh = (kind: CutLook["kind"], source: string): CutLook => ({ element, kind, source, since: now, box, whole: box, weight: 0, around: [] });
    const kind = pictureKind(element);
    if (kind === "image") {
      const image = element as HTMLImageElement;
      // While another source loads, the picture before it still stands.
      if (!image.complete) return old;
      if (image.naturalWidth === 0) return undefined;
      const source = image.currentSrc || image.src;
      return old?.source === source ? old : { ...fresh("image", source), natural: [image.naturalWidth, image.naturalHeight] };
    }
    if (kind === "canvas") {
      if (old && !drawn.has(element)) return old;
      const next = fresh("canvas", "");
      next.whole = element.getBoundingClientRect();
      next.print = printOf(next);
      return old?.print && next.print && !cutDiffers(old.print, next.print, next.whole) ? old : next;
    }
    if (kind === "svg") {
      // Its own motion (a stroke drawing in, a part that fades) is no cut, and what it ends on is another drawing.
      if (stirring.has(element) || element.querySelector("animate, animateTransform, animateMotion, set")) return fresh("svg", "");
      const signature = signatureOf(element);
      if (old && signatures.get(element) === signature && old.print !== undefined) return old;
      signatures.set(element, signature);
      const next = fresh("svg", "");
      next.whole = element.getBoundingClientRect();
      next.print = printOf(next);
      return old?.print && next.print && !cutDiffers(old.print, next.print, next.whole) ? old : next;
    }
    const source = cutBackground(getComputedStyle(element).backgroundImage);
    if (!source) return undefined;
    if (old?.source === source) return old;
    let next = arriving.get(element);
    if (next?.source !== source) {
      const image = new Image();
      image.onload = () => { reread = Math.max(reread, 2); };
      image.src = source;
      next = { ...fresh("background", source), image };
      arriving.set(element, next);
    }
    if (next.image!.complete && next.image!.naturalWidth > 0) {
      arriving.delete(element);
      return { ...next, since: now, box, natural: [next.image!.naturalWidth, next.image!.naturalHeight] };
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
    for (const back of all) for (const front of all) {
      if (front === back || own.get(front)! < 0.05 || cutShared(front.box, back.box) < CUT_SAME_PLACE * cutArea(back.box)) continue;
      if (cutInFront(front.element, back.element) > 0) back.weight *= 1 - own.get(front)! * (cutSolid(front.print) >= 0.6 ? 1 : 0);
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
    if (["filter", "clipPath", "maskImage", "maskPosition", "maskSize", "webkitMaskImage", "backgroundImage"].some((key) => names.has(key))) return true;
    // A part that dims as it is pressed hides nothing, so only an opacity that goes most of the way softens a change.
    if (names.has("opacity")) {
      const values = keyframes.flatMap((keyframe) => "opacity" in keyframe ? [Number(keyframe.opacity)] : []);
      if (values.length < 2 || Math.max(...values) - Math.min(...values) >= 0.5) return true;
    }
    // One picture that slides or turns away from the other; a press that scales the box around both is not that.
    return holds === 1 && ["transform", "translate", "scale", "rotate"].some((key) => names.has(key));
  });
  /** Whether something that is no picture hides the place, so nobody saw the change. */
  const covered = (after: CutLook) => {
    const { left, top, right, bottom } = after.box;
    const hidden = [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]].filter(([x, y]) => {
      for (const element of document.elementsFromPoint(left + (right - left) * x!, top + (bottom - top) * y!)) {
        if (element.contains(after.element) || after.element.contains(element)) return false;
        if (!pictureKind(element) && colourOf(getComputedStyle(element).backgroundColor)[3]! >= 230 && opacityOf(element) >= 0.9) return true;
      }
      return false;
    });
    return hidden.length >= 3;
  };
  /** The boxes that hold words or a control on the screen now, to tell another page from a picture that changed. */
  const placesNow = (): CutBox[] => {
    const now: CutBox[] = [];
    let seen = 0;
    for (const element of document.body?.querySelectorAll("h1, h2, h3, h4, h5, h6, p, a, button, input, select, textarea, label, li, td, th, span, div") ?? []) {
      if (now.length >= CUT_PLACES || seen >= 1500) break;
      seen++;
      if (!element.matches("button, input, select, textarea") && ![...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.nodeValue!.trim())) continue;
      const box = element.getBoundingClientRect();
      if (box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth) now.push(box);
    }
    return now;
  };
  const anotherPage = (before: CutBox[]) => {
    if (before.length < 2) return false;
    const now = placesNow();
    const kept = before.filter((box) => now.some((other) => cutShared(box, other) >= 0.5 * Math.min(cutArea(box), cutArea(other))));
    return kept.length < before.length / 2;
  };
  const near = (at: number, candidate: CutCandidate) => at >= candidate.from - CUT_HELD_MS && at <= candidate.at + CUT_HELD_MS;
  /** Whether the change is a choice, another tab, a scroll or the page's own colours, all of which change at once. */
  const expected = (candidate: CutCandidate) => {
    const { before, after } = candidate;
    const panel = after.around.find((node) => node.getAttribute("role") === "tabpanel");
    return near(themed, candidate) || (panel !== undefined && (near(tabbed, candidate) || !before.around.includes(panel))) ||
      chosen.some(({ element, at }) => near(at, candidate) && before.around.includes(element) && after.around.includes(element) &&
        cutArea(element.getBoundingClientRect()) <= 4 * cutArea(after.box));
  };

  const judge = (candidate: CutCandidate) => {
    const { before, gap, shown } = candidate;
    const after = shown.at(-1)!;
    if (candidate.excused || shown.length > 3 || expected(candidate) || reported.some((box) => cutSamePlace(box, after.box))) return;
    const [a, b] = [before.print, after.print];
    let doubt = "";
    if (a && b) {
      if (cutSolid(b) < 0.02 || cutEven(a) || cutEven(b) || !cutDiffers(a, b, after.whole)) return;
      if (before.kind !== "canvas" && before.kind !== "svg" && after.kind !== "canvas" && after.kind !== "svg" && cutSamePhoto(a, b)) return;
      if (after.natural && cutPlaceholder(a) && !cutPlaceholder(b)) return;
      if (shown.slice(0, -1).some(({ print }) => print && cutBlend(a, print, b))) return;
      // An outline or a badge that arrives over a picture leaves it standing.
      if (cutSolid(b) < CUT_SAME_PLACE && before.element.isConnected && looks.get(before.element) === before && opacityOf(before.element) >= 0.9) return;
    } else {
      const file = (source: string) => source.split(/[?#]/)[0]!;
      if (before.source === after.source) return;
      const [size, next] = [before.natural, after.natural];
      const resized = size && next && size[0] !== next[0] && Math.abs(size[0] / size[1] - next[0] / next[1]) < 0.02;
      if (file(before.source) === file(after.source) || resized) doubt = "a picture's address changed, and its pixels cannot be read to tell another size of it from another picture (it comes from another origin)";
    }
    if (anotherPage(candidate.places)) return;
    if (!doubt && gap > CUT_GAP_MS) doubt = `a picture changed to another across ${Math.round(gap)}ms without a frame, in which a short fade could have played unseen`;
    reported.push(after.box);
    if (doubt) unsure(doubt);
    else found(after.element, `a picture of ${Math.round(after.box.right - after.box.left)} by ${Math.round(after.box.bottom - after.box.top)}px changed to another in one frame, with nothing between them: fade between the two`);
  };

  const compare = (now: number, gap: number) => {
    const all = [...looks.values()];
    const full = new Set(all.filter((each) => each.weight >= 0.9));
    const partial = all.filter((each) => each.weight > 0.1 && each.weight < 0.9);
    for (const each of full) if (!standing.has(each)) each.since = now;
    const waiting = (box: CutBox) => candidates.some((candidate) => cutSamePlace(candidate.before.box, box) || cutSamePlace(candidate.after.box, box));
    for (const each of standing) {
      if (full.has(each) || each.print === undefined || last - each.since < CUT_HELD_MS || waiting(each.box)) continue;
      leaving.push({ look: each, at: last, gap, standing, places });
    }
    const made: CutCandidate[] = [];
    leaving = leaving.filter((left) => {
      if (partial.some((each) => cutSamePlace(each.box, left.look.box))) return false;
      left.gap = Math.max(left.gap, gap);
      const after = [...full].find((each) => !left.standing.has(each) && cutSamePlace(each.box, left.look.box));
      if (!after) return now - left.at <= CUT_HELD_MS;
      const before = left.look;
      // A picture that came from, or went to, another place was moved: a list that reorders, a slide, a reused row.
      const moved = (one: CutLook, then: Iterable<CutLook>, later: Iterable<CutLook>) =>
        one.source !== "" && [...then].some((each) => each.source === one.source && !cutSamePlace(each.box, one.box) && ![...later].some((other) => other.source === each.source && cutSamePlace(other.box, each.box)));
      const scroll = scrolled && now - scrolled.at < 2 * CUT_HELD_MS && (scrolled.target === document || after.around.includes(scrolled.target as Element));
      made.push({ before, after, at: now, from: left.at, gap: left.gap, shown: [after], places: left.places, frames: 0,
        excused: !!scroll || moved(after, left.standing, full) || moved(before, full, left.standing) || covered(after) || softened(before, after) });
      return false;
    });
    if (made.reduce((sum, { after }) => sum + cutArea(after.box), 0) >= CUT_SAME_PLACE * innerWidth * innerHeight) for (const each of made) each.excused = true;
    candidates.push(...made);
    candidates = candidates.filter((candidate) => {
      const current = candidate.shown.at(-1)!;
      candidate.frames++;
      // An animation the change started may begin a frame after it.
      if (candidate.frames === 2 && softened(candidate.before, current)) return false;
      const here = [...full].filter((each) => cutSamePlace(each.box, candidate.before.box) || cutSamePlace(each.box, candidate.after.box));
      if (!here.includes(current)) {
        const next = here[0];
        if (next) {
          candidate.shown.push(next);
          if (now - candidate.at <= CUT_HELD_MS) candidate.gap = Math.max(candidate.gap, gap);
        } else if (partial.some((each) => cutSamePlace(each.box, candidate.after.box)) ? now - candidate.at <= CUT_HELD_MS : true) return false;
      }
      return true;
    });
    standing = full;
  };

  const settle = (now: number) => {
    let budget = 2;
    for (const each of standing) {
      if (each.print !== undefined || now - each.since < CUT_HELD_MS || budget === 0) continue;
      each.print = printOf(each);
      budget--;
    }
    candidates = candidates.filter((candidate) => {
      const current = candidate.shown.at(-1)!;
      if (now - candidate.at < CUT_SETTLE_MS) return true;
      if (now - current.since < CUT_HELD_MS || current.print === undefined) return now - candidate.at < 2 * CUT_SETTLE_MS;
      judge(candidate);
      return false;
    });
    while (chosen.length > 0 && now - chosen[0]!.at > 2 * CUT_SETTLE_MS) chosen.shift();
  };

  const stir = () => { rescan = 3; reread = 3; };
  const watcher = typeof MutationObserver === "function" ? new MutationObserver((records) => {
    stir();
    const now = performance.now();
    for (const { type, target, attributeName } of records) {
      if (type !== "attributes" || !(target instanceof Element)) continue;
      if (target instanceof HTMLCanvasElement) drawn.add(target);
      if (attributeName === "aria-selected" && target.getAttribute("role") === "tab") tabbed = now;
      if (CUT_CHOSEN.includes(attributeName!) || (attributeName === "data-state" && /^(un)?checked$|^o(n|ff)$/.test(target.getAttribute("data-state") ?? ""))) chosen.push({ element: target, at: now });
    }
  }) : undefined;
  const scroll = (event: Event) => {
    if (event.target instanceof Node) scrolled = { target: event.target, at: performance.now() };
    stir();
  };
  const change = (event: Event) => {
    if (event.target instanceof Element) for (const node of cutAround(event.target).slice(0, 4)) chosen.push({ element: node, at: performance.now() });
    stir();
  };
  const stirs = ["load", "pointerover", "pointerdown", "pointerup", "keydown", "keyup", "focusin", "focusout", "click", "transitionend", "animationend"];
  const draws = typeof CanvasRenderingContext2D === "undefined" ? undefined : CanvasRenderingContext2D.prototype as unknown as Record<string, unknown>;
  const restore: (() => void)[] = [];
  watcher?.observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  for (const type of stirs) document.addEventListener(type, stir, { capture: true, passive: true });
  document.addEventListener("scroll", scroll, { capture: true, passive: true });
  document.addEventListener("change", change, true);
  addEventListener("resize", stir);
  // A canvas is read only in a frame it was drawn in, since reading one costs the page time.
  for (const method of CUT_DRAWS) {
    const original = draws?.[method];
    if (!draws || typeof original !== "function") continue;
    const wrapped = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      if (this.canvas instanceof HTMLCanvasElement) drawn.add(this.canvas);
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
      const gap = last === 0 ? 0 : now - last;
      let moves = false;
      for (const { effect } of running()) {
        const target = effect.target!;
        const svg = target.closest("svg");
        if (svg && svg !== target) {
          stirring.add(svg);
          moves = true;
        }
        if (elements.some((element) => target.contains(element)) || effect.getComputedTiming().iterations !== Infinity) moves = true;
      }
      if (moves) reread = Math.max(reread, 2);
      if (drawn.size > 0) reread = Math.max(reread, 1);
      if (rescan > 0 || reread > 0) {
        quietSince = now;
        placesDue = true;
        if (rescan > 0) {
          collect();
          const colour = [document.documentElement, document.body].map((each) => each ? getComputedStyle(each).backgroundColor : "").join();
          if (theme && colour !== theme) themed = performance.now();
          theme = colour;
        }
        look(now);
        rescan--;
        reread--;
      } else if (placesDue && now - quietSince >= CUT_HELD_MS) {
        placesDue = false;
        places = elements.length > 0 ? placesNow() : [];
      }
      compare(now, gap);
      settle(now);
      for (const element of elements) stirring.delete(element);
      drawn.clear();
      last = now;
    },
    /** Whether a change is still being judged, so the page is not at rest yet. */
    judging: () => leaving.length > 0 || candidates.length > 0,
    /** Starts afresh: the page is about to be drawn again, or moved, by the test and not by the app. */
    forget() {
      abandon("a picture changed just before the test drew the page afresh: wait for the page to come to rest first");
      looks.clear();
      standing = new Set();
      stir();
    },
    stop() {
      abandon("a picture changed just before the watch stopped: wait for the page to come to rest first");
      watcher?.disconnect();
      for (const type of stirs) document.removeEventListener(type, stir, true);
      document.removeEventListener("scroll", scroll, true);
      document.removeEventListener("change", change, true);
      removeEventListener("resize", stir);
      for (const undo of restore) undo();
    },
  };
}
