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
  parent?: Node;
  nodes?: Node[];
  walkDecls?: (cb: (decl: Node) => void) => void;
  insertAfter?: (prev: Node, node: object) => unknown;
  append: (node: object) => unknown;
  prepend: (node: object) => unknown;
  walkRules: (cb: (rule: Node) => void) => void;
}

const CLIP = "(clip-path: shape(from 0 0, close))";
const MISSING = `(not (corner-shape: squircle)) and ${CLIP}`;
const ENCLOSING_CIRCLE = 0.55;
const KEYS = ["tl", "tr", "br", "bl"] as const;
const LONGHANDS: Record<string, number> = {
  "border-top-left-radius": 0, "border-start-start-radius": 0,
  "border-top-right-radius": 1, "border-start-end-radius": 1,
  "border-bottom-right-radius": 2, "border-end-end-radius": 2,
  "border-bottom-left-radius": 3, "border-end-start-radius": 3,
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
      // The elements whose own rules set an outline the ring's layer redraws: only those hide their native outline.
      const ringed = new Set<string>();
      root.walkDecls?.((decl) => {
        if (decl.value?.includes("squircle-stroke()")) decl.value = decl.value.replaceAll("squircle-stroke()", strokePath());
        if (decl.parent?.type !== "rule" || skipped(decl.parent)) return;
        const viaTailwind = decl.prop === "outline-style" && decl.value!.startsWith("var(--tw-outline-style");
        for (const [prop, value] of viaTailwind ? [["--sq-on", "1"]] as [string, string][] : mirrored(decl.prop!, decl.value!)) {
          if (!viaTailwind) decl.parent!.insertAfter!(decl, { prop, value });
          if (prop === "--sq-on" && decl.prop !== "--tw-outline-style" && value !== "0" && value !== "2") for (const s of decl.parent!.selectors ?? [decl.parent!.selector!]) { const subject = subjectOf(s); if (subject !== null) ringed.add(subject); }
        }
      });
      const selectors = new Set<string>();
      const lone = new Set<string>();
      // Two rules in the same place (the same @media, @supports or layer) that round to the same radii need the
      // same fallback declarations: grouped by parent and by those declarations, they share one sibling rule
      // instead of each writing its own, which is the only duplication this pass can safely remove (a rule's own
      // class is unique, so no other group ever claims its selector).
      const groups = new Map<Node, Map<string, { vars: string[]; radii: string[]; selectors: string[] }>>();
      root.walkRules((rule) => {
        if (skipped(rule)) return;
        const corners = cornersOf(rule);
        if (!corners.some((c) => c !== null && !isRound(c, rule))) return;
        const vars: string[] = [];
        const radii = corners.map((c, i) => {
          const round = c === null || isRound(c, rule);
          vars.push(`--sq-${KEYS[i]}: ${round ? "0px" : c}`);
          return round ? (c ?? "0") : `calc(${c} * ${ENCLOSING_CIRCLE})`;
        });
        let byBody = groups.get(rule.parent!);
        if (!byBody) groups.set(rule.parent!, (byBody = new Map()));
        const key = `${vars.join(";")}|${radii.join(" ")}`;
        for (const s of rule.selectors ?? [rule.selector!]) {
          const own = vendorOnly(s);
          const groupKey = own ? `${key}|${s}` : key;
          let group = byBody.get(groupKey);
          if (!group) byBody.set(groupKey, (group = { vars, radii, selectors: [] }));
          group.selectors.push(s);
          (own ? lone : selectors).add(s);
        }
      });
      for (const [parent, byBody] of groups) {
        for (const group of byBody.values()) {
          const sibling = { selector: group.selectors.join(","), nodes: [] as object[] };
          for (const v of group.vars) sibling.nodes.push({ prop: v.split(": ")[0], value: v.split(": ")[1] });
          sibling.nodes.push({ prop: "border-radius", value: group.radii.join(" ") });
          const wrap = { name: "supports", params: MISSING, nodes: [sibling] };
          parent.append(wrap);
        }
      }
      if (selectors.size + lone.size === 0) return;
      // A selector list is dropped whole by an engine that cannot parse one of its selectors (WebKit on ::-moz-color-swatch), so a vendor pseudo-element gets a rule of its own.
      const lists = [...(selectors.size ? [[...selectors].join(",\n")] : []), ...lone];
      const layer = {
        name: "layer",
        params: "squircle-corners",
        nodes: [
          { name: "supports", params: "(corner-shape: squircle)", nodes: lists.map((selector) => ({ selector, nodes: [{ prop: "corner-shape", value: "squircle" }] })) },
          { name: "supports", params: MISSING, nodes: [
            ...lists.map((selector) => ({ selector, nodes: [{ prop: "--sq-clip", value: clipPath() }, { prop: "clip-path", value: "var(--sq-clip)" }, { prop: "position", value: "relative" }, { prop: "--sq-host", value: "1" }, { prop: "--sq-ro", value: "calc(var(--sq-oo) + var(--sq-ow) * var(--sq-on))" }, ...ringSizes(), { prop: "--sq-rp", value: ringPath() }] })),
            // Only an outline the plugin copied is redrawn by the ring's layer, so only a host that one of those rules selects hides its own.
            ...(ringed.size ? guarded(lists, "after", ringed.has("") ? "" : `:where(${[...ringed].join(", ")})`, [{ prop: "outline-color", value: "transparent", important: true }]) : []),
            // A host the ring's layer must leave alone is marked off here, once, so the layer's rule need not repeat the host selectors.
            { selector: `:where(${AWAY}, [class*="after:"], [class*="::after"])`, nodes: [{ prop: "--sq-host", value: "0", important: true }] },
            { name: "container", params: DRAWS_RING, nodes: [{ selector: "::after", nodes: [...["--sq-tl", "--sq-tr", "--sq-br", "--sq-bl", ...PROPERTIES.map(([name]) => name)].map((prop) => ({ prop, value: "inherit", important: true })), ...ringLayer()] }] },
          ] },
        ],
      };
      root.append(layer);
      for (const [name, syntax, initial] of [...PROPERTIES, ["--sq-host", '"<number>"', "0"] as const]) root.prepend({ name: "property", params: name, nodes: [{ prop: "syntax", value: syntax }, { prop: "inherits", value: "false" }, ...(initial ? [{ prop: "initial-value", value: initial }] : [])] });
      for (const k of KEYS) root.prepend({ name: "property", params: `--sq-${k}`, nodes: [{ prop: "syntax", value: '"<length-percentage>"' }, { prop: "inherits", value: "false" }, { prop: "initial-value", value: "0px" }] });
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
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    const ch = list[i];
    if (ch === "\\") { i++; continue; }
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === "," && depth === 0) { out.push(list.slice(start, i)); start = i + 1; }
  }
  out.push(list.slice(start));
  return out.map((s) => s.trim()).filter(Boolean);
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
  return order.map((declBody) => {
    const seen = new Set<string>();
    const merged = bySelectors.get(declBody)!.filter((s) => (seen.has(s) ? false : (seen.add(s), true)));
    return `${merged.join(",")}{${declBody}}`;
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

// A selector that names another engine's pseudo-element (::-moz-color-swatch), which the other engines cannot parse.
function vendorOnly(selector: string): boolean {
  return /::-(moz|ms|o)-/.test(selector);
}

function skipped(rule: Node): boolean {
  for (let p = rule.parent; p; p = p.parent) {
    if (p.type === "rule") return true;
    if (p.type === "atrule" && (/keyframes$/.test(p.name!) || p.name === "property" || p.name === "font-face" || /corner-shape|--corner-shape/.test(p.params ?? ""))) return true;
  }
  return false;
}

// The four corners' radii as written (top-left, top-right, bottom-right, bottom-left), or null for a corner the rule leaves alone.
function cornersOf(rule: Node): (string | null)[] {
  const out: (string | null)[] = [null, null, null, null];
  for (const decl of rule.nodes ?? []) {
    if (decl.type !== "decl") continue;
    const value = decl.value!.trim();
    if (decl.prop === "border-radius" && !value.includes("/")) {
      const [a, b = a, c = a, d = b] = splitCornerRadii(value);
      out.splice(0, 4, a ?? null, b ?? null, c ?? null, d ?? null);
    } else if (decl.prop! in LONGHANDS) out[LONGHANDS[decl.prop!]!] = splitCornerRadii(value)[0] ?? null;
  }
  return out;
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

// The ring's layer draws from the host's outline, which its pseudo-element cannot read, so every rule that sets one also sets a
// copy it can: width, offset, colour, and whether the style draws at all (Tailwind's via --tw-outline-style).
const PROPERTIES: [string, string, string | null][] = [
  ["--sq-ow", '"<length>"', "0px"], ["--sq-oo", '"<length>"', "0px"], ["--sq-on", '"<number>"', "0"], ["--sq-oc", '"*"', null],
  ["--sq-bw", '"<length>"', "0px"],
];
const WIDTHS: Record<string, string> = { thin: "1px", medium: "3px", thick: "5px" };
const STYLES = /^(none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset|auto)$/;
// 0 draws nothing, 1 is solid, which the layer can draw, and 2 is any other style, which the host draws itself.
const on = (style: string) => (/^var\(--tw-outline-style/.test(style) ? "1" : /^(none|hidden)$/.test(style) ? "0" : /^solid$/.test(style) ? "1" : "2");

// The copies one declaration sets, if it sets an outline.
function mirrored(prop: string, value: string): [string, string][] {
  const v = value.trim();
  if (prop === "--tw-outline-style") return [["--sq-on", on(v)]];
  if (prop === "outline-width") return [["--sq-ow", WIDTHS[v] ?? v]];
  if (prop === "outline-offset") return [["--sq-oo", v]];
  if (prop === "outline-color") return [["--sq-oc", v]];
  if (prop === "border-width" && splitCornerRadii(v).length === 1) return [["--sq-bw", WIDTHS[v] ?? v]];
  if (prop === "outline-style") return [["--sq-on", on(v)]];
  if (prop !== "outline") return [];
  const out: [string, string][] = [];
  const colour: string[] = [];
  for (const token of splitCornerRadii(v)) {
    if (STYLES.test(token) || token.startsWith("var(--tw-outline-style")) out.push(["--sq-on", on(token)]);
    else if (WIDTHS[token] || /^(-?[\d.]+[a-z%]*|calc\(.*)$/.test(token)) out.push(["--sq-ow", WIDTHS[token] ?? token]);
    else colour.push(token);
  }
  if (!out.some(([p]) => p === "--sq-on")) out.push(["--sq-on", "0"]);
  if (colour.length) out.push(["--sq-oc", colour.join(" ")]);
  return out;
}

const DRAWS_RING = "style(--sq-host: 1) and style(--sq-on: 1) and (not style(--sq-ow: 0px))";
/** A scroll container's pseudo-elements scroll with its content, and its overflow clips a ring outside its box, so it keeps its own outline. */
const SCROLLER = ["", "-x", "-y"].flatMap((axis) => ["auto", "scroll"].map((v) => `[class*="overflow${axis}-${v}"]`)).join(", ");
/** A host that clips its overflow would cut off a ring outside its box, so it keeps its own outline. */
const CLIPPER = [...["", "-x", "-y"].flatMap((axis) => ["hidden", "clip"].map((v) => `[class*="overflow${axis}-${v}"]`)), '[class*="truncate"]', '[class*="line-clamp-"]'].join(", ");
const AWAY = `${SCROLLER}, ${CLIPPER}`;
const RING_OUTER = "var(--sq-ro)";
/** How far the ring's layer reaches outside the host's border box: room for any ring Ouro draws. */
const REACH = "16px";

/** Each corner's radius grown for the ring's outer and inner edges, which the shared ring path uses a dozen times. */
function ringSizes(): object[] {
  return (["tl", "tr", "br", "bl"] as const).flatMap((k) => [["a", RING_OUTER], ["b", "var(--sq-oo)"]].map(([n, grow]) => ({ prop: `--sq-${n}-${k}`, value: `max(0px, min(var(--sq-${k}, 0px), 50%) + ${grow})` })));
}

/** The ring as two subpaths of the host's own box, written once: the host's clip keeps it, and its layer is cut to it. */
function ringPath(): string {
  return `${squircle(uniform(RING_OUTER), "0px", "move to", false, "a")}, ${squircle(uniform("var(--sq-oo)"), "0px", "move to", true, "b")}`;
}

/** The focus ring: its colour spread round a box the host's own size, cut to the ring between the squircles. */
function ringLayer(): object[] {
  return [
    { prop: "content", value: '""' }, { prop: "position", value: "absolute" }, { prop: "pointer-events", value: "none" },
    { prop: "inset", value: "calc(-1 * var(--sq-bw))" },
    { prop: "background", value: "var(--sq-oc, currentColor)" },
    { prop: "box-shadow", value: `0 0 0 ${REACH} var(--sq-oc, currentColor)` },
    { prop: "--sq-rc", value: "shape(evenodd from 0 0, var(--sq-rp))" },
    { prop: "clip-path", value: "var(--sq-rc)" },
  ];
}

/**
 * A rule on the host selectors whose element leaves `pseudo` to the plugin. An element whose own classes style that
 * pseudo-element (an avatar's initials, a current-page bar, a hit area) keeps it, and keeps its own border or outline too.
 * @claim "An element whose own classes style that pseudo-element (an avatar's initials, a current-page bar, a hit area) keeps it, and keeps its own border or outline too." scripts/squircle-corners.test.mjs verify:testExists(scripts/squircle-corners.test.mjs::squircle corners: a rounded rule gets a sibling that records its radii and shrinks its own, and one --sq-clip shape in the lowest layer, which and the fallback clip)
 */
function guarded(lists: string[], pseudo: "after", suffix: string, nodes: object[]): object[] {
  return lists.flatMap((list) => {
    const own = splitSelectors(list).filter((s) => !/::|:(before|after|first-line|first-letter|marker|placeholder|selection|backdrop)\b/.test(s));
    // One guard for the whole list, not one a selector, keeps the layer's size close to the list's own.
    // The ring's layer reaches outside the box, where a host that clips its overflow would cut it off.
    const away = AWAY;
    return own.length ? [{ selector: `:where(${own.join(", ")}):not([class*="${pseudo}:"], [class*="::${pseudo}"], ${away})${suffix}`, nodes }] : [];
  });
}

/**
 * The element a selector picks, as its last compound without pseudo-classes (`.a:focus-visible` is `.a`, and a bare
 * `:focus-visible` is ""), or null for a pseudo-element's selector.
 */
function subjectOf(selector: string): string | null {
  if (/::|:(before|after|first-line|first-letter|marker|placeholder|selection|backdrop)\b/.test(selector)) return null;
  let start = 0, depth = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === "\\") { i++; continue; }
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (depth === 0 && /[\s>+~]/.test(ch!)) start = i + 1;
  }
  let out = "";
  for (let i = start; i < selector.length; i++) {
    const ch = selector[i]!;
    if (ch === "\\") { out += ch + (selector[i + 1] ?? ""); i++; continue; }
    if (ch === "[") { const end = matchingClose(selector, i, "[", "]"); if (end < 0) return null; out += selector.slice(i, end + 1); i = end; continue; }
    if (ch === ":") {
      let j = i + 1;
      while (j < selector.length && /[\w-]/.test(selector[j]!)) j++;
      if (selector[j] === "(") { i = matchingClose(selector, j, "(", ")"); if (i < 0) return null; } else i = j - 1;
      continue;
    }
    out += ch;
  }
  return out.trim();
}

/** A length for the top, right, bottom and left sides. */
type Sides = [string, string, string, string];

/**
 * One closed squircle subpath round the host's border box, grown by `out` (a negative length shrinks it), in a box whose
 * edges sit `shift` outside the host's. A corner keeps its curve's centre: its box runs from `out` outside the edge to the
 * radius inside it, as an engine grows a squircle for an outline and shrinks it for a border's inner edge.
 */
function squircle(out: Sides, shift = "0px", start = "move to", reverse = false, sizes?: string): string {
  const [top, right, bottom, left] = out;
  // Each corner as [key, its vertical side's growth, its horizontal side's growth, right?, bottom?, the order of its own axes].
  const corners = [["tl", left, top, false, false], ["tr", right, top, true, false], ["br", right, bottom, true, true], ["bl", left, bottom, false, true]] as const;
  // Terms that are zero are left out, which keeps the compiled clip short.
  const zero = (v: string) => v === "0px";
  const at = (offset: string, far: boolean) => {
    const terms = [...(zero(shift) ? [] : [shift]), ...(offset ? [far ? offset : bare(offset)] : [])];
    if (far) return `calc(100% - ${terms.join(" - ") || "0px"})`;
    return terms.length ? `calc(${terms.join(" + ")})` : "0px";
  };
  // Only a sum may lose its parentheses, and only where it is added: subtracted, it would change sign.
  const bare = (v: string) => {
    if (!v.startsWith("(") || !v.endsWith(")")) return v;
    let depth = 0;
    for (let i = 0; i < v.length - 1; i++) {
      if (v[i] === "(") depth++;
      else if (v[i] === ")" && --depth === 0) return v;
    }
    return v.slice(1, -1);
  };
  const points = corners.flatMap(([k, ex, ey, far, low], i) => {
    // A radius past half the box is drawn at half, as the engines scale radii that overlap (exact for a square box), and one
    // shrunk past zero is a square corner.
    const radius = `min(var(--sq-${k}, 0px), ${zero(shift) ? "50%" : `50% - ${shift}`})`;
    const axis = (grow: string, t: number) => {
      const size = zero(grow) ? radius : sizes ? `var(--sq-${sizes}-${k})` : `max(0px, ${radius} + ${grow})`;
      const scaled = t === 0 ? "" : t === 1 ? size : `${t} * ${size}`;
      if (zero(grow)) return scaled && `(${scaled})`;
      return scaled ? `(${scaled} - ${grow})` : `(-1 * ${grow})`;
    };
    const corner = squircleCorner.map(([u, v]) => (i % 2 ? [v, u] : [u, v]) as [number, number]);
    return corner.map(([u, v]) => `${at(axis(ex, u), far)} ${at(axis(ey, v), low)}`);
  });
  // points holds four corners of seven points: a start, then two cubic segments of three.
  const order = reverse ? [0, 3, 2, 1] : [0, 1, 2, 3];
  const parts: string[] = [];
  for (const c of order) {
    const p = points.slice(c * 7, c * 7 + 7);
    if (reverse) p.reverse();
    parts.push(parts.length ? `line to ${p[0]}` : `${start} ${p[0]}`, `curve to ${p[3]} with ${p[1]} / ${p[2]}`, `curve to ${p[6]} with ${p[4]} / ${p[5]}`);
  }
  return [...parts, "close"].join(", ");
}

const uniform = (length: string): Sides => [length, length, length, length];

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
    ...squirclePath(), "var(--sq-rp)", "var(--sq-notch, move to 0 0, close))",
  ].join(", ");
}
