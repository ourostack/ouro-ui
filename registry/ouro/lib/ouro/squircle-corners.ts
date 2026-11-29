import { squircleCorner, splitCornerRadii } from "./squircle-curve.ts";

export { squircleCorners };
export { squircleCornersDedupe };
export default squircleCorners;

interface Node {
  type: string;
  name?: string;
  params?: string;
  selector?: string;
  selectors?: string[];
  prop?: string;
  value?: string;
  important?: boolean;
  parent?: Node;
  nodes?: Node[];
  walkDecls?: (cb: (decl: Node) => void) => void;
  append: (node: object) => unknown;
  prepend: (node: object) => unknown;
  after: (node: object) => unknown;
  walkRules: (cb: (rule: Node) => void) => void;
}

const CLIP = "(clip-path: shape(from 0 0, close))";
const MISSING = `(not (corner-shape: squircle)) and ${CLIP}`;
const ENCLOSING_CIRCLE = 0.543;
const KEYS = ["tl", "tr", "br", "bl"] as const;
const RADIUS_PROPERTIES = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"] as const;
const LONGHANDS: Record<string, number | [number, number]> = {
  "border-top-left-radius": 0, "border-start-start-radius": [0, 1],
  "border-top-right-radius": 1, "border-start-end-radius": [1, 0],
  "border-bottom-right-radius": 2, "border-end-end-radius": [2, 3],
  "border-bottom-left-radius": 3, "border-end-start-radius": [3, 2],
};

/**
 * A PostCSS plugin that draws Ouro's squircle corners at build time, in engines without `corner-shape` (WebKit's WKWebView).
 * Where `corner-shape` exists it sets `corner-shape: squircle` instead.
 *
 * Use `squircle-stroke()` on the paint pseudo, inheriting the host's four `--sq-*` radii.
 * Set width with `--ouro-squircle-stroke-<side>`: top, right, bottom or left.
 * Stroke widths default to 1px and clamp between zero and half their axis; unset radii use zero.
 * @claim "Stroke widths default to 1px and clamp between zero and half their axis; unset radii use zero." scripts/squircle-stroke.test.mjs verify:testExists(scripts/squircle-stroke.test.mjs::squircle strokes preserve their painted contours)
 *
 * @example
 * // vite.config.ts: css: { postcss: { plugins: [squircleCorners()] } }
 * // CSS:
 * // .edge { position: relative; border-radius: var(--ouro-control-radius); }
 * // @supports not (corner-shape: squircle) {
 * //   .edge::after {
 * //     content: ""; position: absolute; inset: 0; pointer-events: none;
 * //     --sq-tl: inherit; --sq-tr: inherit; --sq-br: inherit; --sq-bl: inherit;
 * //     --ouro-squircle-stroke-bottom: 2px;
 * //     background: var(--border); clip-path: squircle-stroke();
 * //   }
 * // }
 *
 * It is the one way Ouro UI draws squircles where the engine lacks `corner-shape`: it needs no code in the page.
 */
function squircleCorners(): { postcssPlugin: string; OnceExit(root: unknown): void } {
  return {
    postcssPlugin: "ouro-squircle-corners",
    OnceExit(input: unknown) {
      const root = input as Node;
      root.walkDecls?.((decl) => {
        if (decl.value?.includes("squircle-stroke()")) decl.value = decl.value.replaceAll("squircle-stroke()", strokePath());
      });
      const selectors = new Set<string>();
      let sheetHasRound = false;
      root.walkRules((rule) => {
        if (skipped(rule) || sheetHasRound) return;
        sheetHasRound = cornersOf(rule, false).concat(cornersOf(rule, true)).some((c) => c !== null && isRound(c.value, rule));
      });
      type Declaration = { prop: string; value: string; important?: boolean };
      type Group = { key: string; declarations: Declaration[]; shapes: Declaration[]; selectors: string[]; last: Node };
      const groups = new Map<Node, Group[]>();
      root.walkRules((rule) => {
        if (skipped(rule)) return;
        const logical = (rule.nodes ?? []).some((node) => node.type === "decl" && node.prop && Array.isArray(LONGHANDS[node.prop]));
        let included = false;
        const ltr = logical ? cornersOf(rule, false) : [];
        const twinned = logical && JSON.stringify(ltr) !== JSON.stringify(cornersOf(rule, true));
        for (const direction of twinned ? ["ltr", "rtl"] as const : [undefined]) {
          const corners = cornersOf(rule, direction === "rtl");
          if (corners.every((c) => c === null)) continue;
          const squircle = corners.some((c) => c !== null && !isRound(c.value, rule));
          included ||= squircle;
          const declarations: Declaration[] = [];
          const shapes: Declaration[] = [];
          const first = corners[0];
          const uniform = first !== null && first !== undefined && corners.every((corner) =>
            corner !== null && corner.value === first.value && corner.important === first.important);
          if (uniform) declarations.push({
            prop: "--ouro-fallback-r",
            value: isRound(first.value, rule) ? "0px" : first.value,
            important: first.important,
          });
          const radii = corners.map((c, i) => {
            if (c === null) return null;
            const round = isRound(c.value, rule);
            declarations.push({ prop: `--sq-${KEYS[i]}`, value: uniform ? "var(--ouro-fallback-r)" : round ? "0px" : c.value, important: c.important });
            // an unset shape is squircle (its @property initial value), so a sheet with no round corner writes none
            if (sheetHasRound) shapes.push({ prop: `--sq-s-${KEYS[i]}`, value: round ? "round" : "squircle", important: c.important });
            return { value: round ? c.value : `calc(${uniform ? "var(--ouro-fallback-r)" : c.value} * ${ENCLOSING_CIRCLE})`, important: c.important };
          });
          if (!logical) {
            for (const shape of shapes) rule.append(shape);
            shapes.length = 0;
          }
          if (squircle) {
            if (radii.every((radius) => radius !== null && radius.important === radii[0]!.important)) {
              declarations.push({ prop: "border-radius", value: uniform ? radii[0]!.value : radii.map((radius) => radius!.value).join(" "), important: radii[0]!.important });
            } else {
              radii.forEach((radius, i) => { if (radius) declarations.push({ prop: RADIUS_PROPERTIES[i]!, ...radius }); });
            }
          }
          let byParent = groups.get(rule.parent!);
          if (!byParent) groups.set(rule.parent!, (byParent = []));
          const key = JSON.stringify([declarations, shapes]);
          const previous = byParent.at(-1);
          const nodes = rule.parent!.nodes ?? [];
          const between = previous ? nodes.slice(nodes.indexOf(previous.last) + 1, nodes.indexOf(rule)) : [];
          const safe = between.every((node) => node.type === "comment" ||
            (node.type === "rule" && cornersOf(node).every((corner) => corner === null) &&
              !(node.nodes ?? []).some((decl) => decl.type === "decl" &&
                (decl.prop === "all" || decl.prop === "--ouro-fallback-r" || decl.prop?.startsWith("--sq-")))));
          let group = previous && previous.key === key && safe ? previous : undefined;
          if (!group) byParent.push((group = { key, declarations, shapes, selectors: [], last: rule }));
          const list = rule.selectors ?? [rule.selector!];
          group.selectors.push(...(direction ? list.map((selector) => directionSelector(selector, direction)) : list));
          group.last = rule;
        }
        if (included) for (const s of rule.selectors ?? []) selectors.add(s);
      });
      if (selectors.size === 0) return;
      for (const byParent of groups.values()) {
        for (const group of byParent.reverse()) {
          for (const selector of selectorGroups(group.selectors).reverse()) {
            const sibling = { selector, nodes: group.declarations };
            const wrap = { name: "supports", params: MISSING, nodes: [sibling] };
            group.last.after(wrap);
            if (group.shapes.length) group.last.after({ name: "supports", params: "(corner-shape: squircle)", nodes: [{ selector, nodes: group.shapes }] });
          }
        }
      }
      const lists = selectorGroups([...selectors]);
      const layer = {
        name: "layer",
        params: "squircle-corners",
        nodes: [
          { name: "supports", params: "(corner-shape: squircle)", nodes: lists.map((selector) => ({ selector, nodes: [{ prop: "corner-shape", value: KEYS.map((key) => `var(--sq-s-${key}, squircle)`).join(" ") }] })) },
          { name: "supports", params: MISSING, nodes: lists.map((selector) => ({ selector, nodes: [{ prop: "--sq-clip", value: clipPath() }, { prop: "clip-path", value: "var(--sq-clip)" }] })) },
        ],
      };
      root.append(layer);
      root.prepend({ name: "property", params: "--ouro-fallback-r", nodes: [{ prop: "syntax", value: '"<length-percentage>"' }, { prop: "inherits", value: "false" }, { prop: "initial-value", value: "0px" }] });
      for (const k of KEYS) root.prepend({ name: "property", params: `--sq-${k}`, nodes: [{ prop: "syntax", value: '"<length-percentage>"' }, { prop: "inherits", value: "false" }, { prop: "initial-value", value: "0px" }] });
      for (const k of KEYS) root.prepend({ name: "property", params: `--sq-s-${k}`, nodes: [{ prop: "syntax", value: '"*"' }, { prop: "inherits", value: "false" }, { prop: "initial-value", value: "squircle" }] });
      root.prepend({ name: "property", params: "--sq-notch", nodes: [{ prop: "syntax", value: '"*"' }, { prop: "inherits", value: "false" }] });
      root.prepend({ name: "layer", params: "squircle-corners" });
    },
  };
}

interface CssAsset { type: string; fileName: string; source: string | Uint8Array }

/**
 * A Vite plugin that collapses duplicate `squircleCorners()` output within a built CSS file.
 * Vite's PostCSS pipeline runs `squircleCorners()` once per source CSS file, so a chunk that bundles several source
 * files ends up with a `@layer squircle-corners` carrying a separately-computed copy of the shared boilerplate per
 * source file. The copies are identical (`clipPath()` reads just custom properties), so this merges them into one
 * pair of rules per chunk, after Vite has decided chunking, since an earlier merge could not see the final chunks.
 *
 * @example
 * // vite.config.ts: plugins: [squircleCornersDedupe()], css: { postcss: { plugins: [squircleCorners()] } }
 *
 * Add it beside `squircleCorners()` in a Vite build (not Storybook's dev server, which emits no bundle to dedupe).
 */
function squircleCornersDedupe(): { name: string; apply: "build"; generateBundle(options: unknown, bundle: Record<string, CssAsset>): void } {
  return {
    name: "ouro-squircle-corners-dedupe",
    apply: "build",
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== "asset" || !file.fileName.endsWith(".css") || typeof file.source !== "string") continue;
        file.source = dedupeSquircleCss(file.source);
      }
    },
  };
}

// Finds the index of the character that closes the `open` at `openIndex`, honoring backslash escapes, or -1.
function matchingClose(css: string, openIndex: number, open: string, close: string): number {
  let depth = 0;
  for (let i = openIndex; i < css.length; i++) {
    const ch = css[i];
    if (ch === "\\") { i++; continue; }
    if (ch === open) depth++;
    else if (ch === close) { depth--; if (depth === 0) return i; }
  }
  return -1;
}

// Splits a selector list on its top-level commas, skipping escaped characters and the commas inside :is(), [] and similar.
function splitSelectors(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    const ch = list[i];
    if (ch === "\\") { i++; continue; }
    if (quote) { if (ch === quote) quote = ""; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === "," && depth === 0) { out.push(list.slice(start, i)); start = i + 1; }
  }
  out.push(list.slice(start));
  return out.map((s) => s.trim()).filter(Boolean);
}

function pseudoElementAt(selector: string): number {
  let depth = 0;
  let quote = "";
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === "\\") { i++; continue; }
    if (quote) { if (ch === quote) quote = ""; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === "(" || ch === "[") { depth++; continue; }
    if (ch === ")" || ch === "]") { depth--; continue; }
    if (depth === 0 && ch === ":" && /^::[-\w]+|^:(?:before|after|first-line|first-letter)\b/i.test(selector.slice(i))) return i;
  }
  return -1;
}

// Unknown selectors must not discard the whole rule. :is() forgives unknown pseudo-classes; pseudo-elements cannot
// appear inside it, so each kind gets a separate rule instead.
function selectorGroups(lists: string[]): string[] {
  const groups = new Map<string, string[]>();
  const forgiving = (selector: string) => {
    if (!/(?<!\\):/.test(selector)) return selector;
    if (selector.startsWith(":is(") && matchingClose(selector, 3, "(", ")") === selector.length - 1) return selector;
    return `:is(${selector})`;
  };
  for (const selector of lists.flatMap(splitSelectors)) {
    const pseudo = pseudoElementAt(selector);
    const suffix = pseudo < 0 ? "" : selector.slice(pseudo);
    const prefix = pseudo < 0 ? selector : selector.slice(0, pseudo) || "*";
    const group = groups.get(suffix) ?? [];
    group.push(`${forgiving(prefix)}${suffix}`);
    groups.set(suffix, group);
  }
  return [...groups.values()].map((selectors) => selectors.join(","));
}

// Merges adjacent `selectors{declBody}` rules that share one exact declBody, within one already-bundled span.
function dedupeStyleRules(body: string): string {
  const order: string[] = [];
  const bySelectors = new Map<string, string[]>();
  let i = 0;
  while (i < body.length) {
    const open = body.indexOf("{", i);
    if (open === -1) break;
    const close = matchingClose(body, open, "{", "}");
    if (close === -1) break;
    const selectorText = body.slice(i, open);
    const declBody = body.slice(open + 1, close);
    let selectors = bySelectors.get(declBody);
    if (!selectors) { bySelectors.set(declBody, (selectors = [])); order.push(declBody); }
    selectors.push(...splitSelectors(selectorText));
    i = close + 1;
  }
  return order.flatMap((declBody) => {
    const seen = new Set<string>();
    const merged = bySelectors.get(declBody)!.filter((s) => (seen.has(s) ? false : (seen.add(s), true)));
    return selectorGroups(merged).map((selector) => `${selector}{${declBody}}`);
  }).join("");
}

// Merges adjacent `@supports(params){...}` blocks that share one exact, whitespace-normalized params string, within
// one already-bundled span, and dedupes the style rules inside each merged group.
function dedupeSupportsGroups(layerBody: string): string {
  const order: string[] = [];
  const byParams = new Map<string, { raw: string; body: string }>();
  let i = 0;
  const marker = "@supports";
  while (i < layerBody.length) {
    const at = layerBody.indexOf(marker, i);
    if (at === -1) break;
    const open = layerBody.indexOf("{", at);
    if (open === -1) break;
    const raw = layerBody.slice(at + marker.length, open).trim();
    const close = matchingClose(layerBody, open, "{", "}");
    if (close === -1) break;
    const body = layerBody.slice(open + 1, close);
    const key = raw.replace(/\s+/g, " ");
    let group = byParams.get(key);
    if (!group) { byParams.set(key, (group = { raw, body: "" })); order.push(key); }
    group.body += body;
    i = close + 1;
  }
  return order.map((key) => {
    const group = byParams.get(key)!;
    return `@supports ${group.raw}{${dedupeStyleRules(group.body)}}`;
  }).join("");
}

/**
 * Merges `squircleCorners()`'s repeated boilerplate within one CSS string, working inside its own
 * `@layer squircle-corners` blocks, which hold rules from this plugin alone, so the cascade order of the rest of
 * the file stays as it was. A named CSS layer's content accumulates across its `@layer <name>{...}` blocks
 * wherever they sit, so folding the later blocks into the first one's spot keeps the same cascade.
 */
function dedupeSquircleCss(css: string): string {
  const marker = "@layer squircle-corners{";
  const spans: { start: number; end: number; body: string }[] = [];
  let i = 0;
  while (true) {
    const at = css.indexOf(marker, i);
    if (at === -1) break;
    const open = at + marker.length - 1;
    const close = matchingClose(css, open, "{", "}");
    if (close === -1) break;
    spans.push({ start: at, end: close + 1, body: css.slice(open + 1, close) });
    i = close + 1;
  }
  if (spans.length === 0) return css;
  const merged = dedupeSupportsGroups(spans.map((s) => s.body).join(""));
  let out = "";
  let cursor = 0;
  spans.forEach((span, index) => {
    out += css.slice(cursor, span.start);
    out += index === 0 ? `${marker}${merged}}` : "";
    cursor = span.end;
  });
  out += css.slice(cursor);
  return out;
}

function skipped(rule: Node): boolean {
  for (let p = rule.parent; p; p = p.parent) {
    if (p.type === "rule") return true;
    if (p.type === "atrule" && (/keyframes$/.test(p.name!) || p.name === "property" || p.name === "font-face" || /corner-shape|--corner-shape/.test(p.params ?? ""))) return true;
  }
  return false;
}

// The four corners' radii as written (top-left, top-right, bottom-right, bottom-left), or null for a corner the rule leaves alone.
function cornersOf(rule: Node, rtl = false): ({ value: string; important: boolean } | null)[] {
  const out: ({ value: string; important: boolean } | null)[] = [null, null, null, null];
  const set = (index: number, value: string | undefined, important: boolean) => {
    if (value !== undefined && (!out[index]?.important || important)) out[index] = { value, important };
  };
  for (const decl of rule.nodes ?? []) {
    if (decl.type !== "decl") continue;
    const value = decl.value!.trim();
    if (decl.prop === "border-radius" && !value.includes("/")) {
      const [a, b = a, c = a, d = b] = splitCornerRadii(value);
      [a, b, c, d].forEach((radius, i) => set(i, radius, !!decl.important));
    } else if (decl.prop! in LONGHANDS) {
      const corner = LONGHANDS[decl.prop!]!;
      set(Array.isArray(corner) ? corner[rtl ? 1 : 0]! : corner, splitCornerRadii(value)[0], !!decl.important);
    }
  }
  return out;
}

function directionSelector(selector: string, direction: "ltr" | "rtl"): string {
  const pseudo = pseudoElementAt(selector);
  const at = pseudo < 0 ? selector.length : pseudo;
  return `${selector.slice(0, at)}:where(:dir(${direction}))${selector.slice(at)}`;
}

const px = (v: string) => (/px$/.test(v) ? parseFloat(v) : /rem$/.test(v) ? parseFloat(v) * 16 : NaN);

// Round by intent: a pill, a circle, half the box, half a height or width the same rule sets, or corner-shape: round.
function isRound(value: string, rule: Node): boolean {
  if (/infinity/.test(value) || (/%$/.test(value) && parseFloat(value) >= 50) || px(value) >= 999) return true;
  return (rule.nodes ?? []).some((d) => (d.prop === "corner-shape" && d.value === "round") || ((d.prop === "height" || d.prop === "width") && px(value) >= px(d.value!) / 2 - 0.5));
}

type Insets = Record<"top" | "right" | "bottom" | "left", string>;

function boundedCorner(): [number, number][] {
  const [a, b, c, d] = squircleCorner;
  const t = -3 * c[0] / (d[0] - 3 * c[0]);
  const mix = (p: readonly number[], q: readonly number[]): [number, number] => [p[0]! + (q[0]! - p[0]!) * t, p[1]! + (q[1]! - p[1]!) * t];
  const ab = mix(a, b), bc = mix(b, c), cd = mix(c, d);
  const abc = mix(ab, bc), bcd = mix(bc, cd);
  const start = mix(abc, bcd);
  start[0] = 0;
  return [start, bcd, cd, [...d], [cd[1], cd[0]], [bcd[1], bcd[0]], [start[1], 0]];
}

function squirclePath(insets?: Insets, zeroFallback = false): string[] {
  const radius = (k: string, axis: "x" | "y") => {
    const side = axis === "x" ? (k === "tl" || k === "bl" ? "left" : "right") : (k === "tl" || k === "tr" ? "top" : "bottom");
    const value = `var(--sq-${k}${zeroFallback ? ", 0px" : ""})`;
    return insets ? `max(0px, calc(${value} - ${insets[side]}))` : value;
  };
  const n = (x: number, k: string, axis: "x" | "y") => `calc(${radius(k, axis)} * ${Number(x.toFixed(4))})`;
  const curves = KEYS.map((k, i) => {
    const place = ([u, v]: readonly number[]): [number, number] => [i === 1 || i === 2 ? -u! : u!, i >= 2 ? -v! : v!];
    const full = squircleCorner.map(place);
    // The element box clips the fitted curve's tiny overshoot, but an inner hole has no box of its own.
    const placed = (insets ? boundedCorner() : squircleCorner).map(place);
    if (i === 1 || i === 3) full.reverse();
    if (i === 1 || i === 3) placed.reverse();
    const rel = (p: [number, number], from: [number, number]) => `${n(p[0] - from[0], k, "x")} ${n(p[1] - from[1], k, "y")}`;
    const midpoint = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const segments = [0, 3].flatMap(s => {
      const a = placed[s]!, b = placed[s + 1]!, c = placed[s + 2]!, d = placed[s + 3]!;
      if (!insets) return [[a, b, c, d]];
      const ab = midpoint(a, b), bc = midpoint(b, c), cd = midpoint(c, d);
      const abc = midpoint(ab, bc), bcd = midpoint(bc, cd), centre = midpoint(abc, bcd);
      return [[a, ab, abc, centre], [centre, bcd, cd, d]];
    }).map(([a, b, c, d]) => `curve by ${rel(d!, a!)} with ${rel(b!, a!)} / ${rel(c!, a!)}`);
    if (insets) {
      segments.unshift(`line by ${rel(placed[0]!, full[0]!)}`);
      segments.push(`line by ${rel(full[6]!, placed[6]!)}`);
    }
    return segments.join(", ");
  });
  const forward = (axis: "x" | "y", a: string, b: string) => {
    const edge = insets ? axis === "x" ? `${insets.left} - ${insets.right} - ` : `${insets.top} - ${insets.bottom} - ` : "";
    return `calc(100% - ${edge}${radius(a, axis)} - ${radius(b, axis)})`;
  };
  const backward = (axis: "x" | "y", a: string, b: string) => {
    const edge = insets ? axis === "x" ? ` + ${insets.left} + ${insets.right}` : ` + ${insets.top} + ${insets.bottom}` : "";
    return `calc(${radius(a, axis)} + ${radius(b, axis)}${edge} - 100%)`;
  };
  return [
    `move to ${insets?.left ?? "0"} ${insets ? `calc(${insets.top} + ${radius("tl", "y")})` : radius("tl", "y")}`,
    curves[0]!, `hline by ${forward("x", "tl", "tr")}`, curves[1]!,
    `vline by ${forward("y", "tr", "br")}`, curves[2]!, `hline by ${backward("x", "br", "bl")}`, curves[3]!,
    `vline by ${backward("y", "bl", "tl")}`, "close",
  ];
}

function strokePath(): string {
  const width = (side: string) => `clamp(0px, var(--ouro-squircle-stroke-${side}, 1px), 50%)`;
  const insets: Insets = { top: width("top"), right: width("right"), bottom: width("bottom"), left: width("left") };
  return `shape(evenodd ${squirclePath(undefined, true).join(", ").replace(/^move to/, "from")}, ${squirclePath(insets, true).join(", ")})`;
}

// One path: a rectangle far outside, minus the box, plus the squircle. Under the nonzero rule the slivers a plain circular corner
// leaves are the only part cut, so a shadow, an outline and overflow outside the corners survive. --sq-notch is one more subpath an
// element may set (a circle wound like the box cuts a hole, as an avatar's presence dot does); unset, it is an empty one. The caller
// reads this shape() back through --sq-clip rather than writing it straight into clip-path: Chromium 149 to 157 drops every later
// rule in the stylesheet when a shape() segment is a bare var(), and --sq-notch's fallback here is exactly that (ourostack/ouro-ui#3491).
function clipPath(): string {
  return [
    "shape(nonzero from -9999px -9999px", "hline to calc(100% + 9999px)", "vline to calc(100% + 9999px)", "hline to -9999px", "close",
    "move to 0 0", "vline to 100%", "hline to 100%", "vline to 0", "close",
    ...squirclePath(), "var(--sq-notch, move to 0 0, close))",
  ].join(", ");
}
