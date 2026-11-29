// Tailwind writes each colour with an opacity (bg-primary/10, border-border/70) twice: a plain
// fallback, then the color-mix() version inside @supports (color:color-mix(in lab, red, red)). The
// site's own stylesheets use color-mix() without any fallback, so it already needs a browser that
// has it, and the fallbacks are bytes every page pays for nothing (about 500 gzip bytes of the
// voyage's first-load CSS). This build step keeps the color-mix() rules, without their @supports
// wrapper, and drops the fallback Tailwind put just before each one.
import postcss from "postcss";
import type { Plugin } from "vite";

const SUPPORTS = "@supports (color:color-mix(in lab, red, red)){";

/** The index just after the "}" that closes the block whose body starts at `open`, skipping quoted strings; -1 if it never closes. */
function blockEnd(css: string, open: number): number {
  let depth = 1;
  for (let index = open; index < css.length; index++) {
    const char = css[index];
    if (char === '"' || char === "'") {
      const close = css.indexOf(char, index + 1);
      if (close === -1) return -1;
      index = close;
    } else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) return index + 1;
  }
  return -1;
}

/** The property names a declaration block sets. */
function properties(block: string): string[] {
  return block
    .split(";")
    .map((declaration) => declaration.slice(0, declaration.indexOf(":")).trim())
    .filter(Boolean);
}

/** Minified CSS with Tailwind's color-mix() rules unwrapped and their plain fallbacks gone. */
export function dropColorMixFallbacks(css: string): string {
  let out = "";
  let at = 0;
  for (let start = css.indexOf(SUPPORTS); start !== -1; start = css.indexOf(SUPPORTS, at)) {
    const end = blockEnd(css, start + SUPPORTS.length);
    if (end === -1) break;
    const inner = css.slice(start + SUPPORTS.length, end - 1);
    let before = css.slice(at, start);
    const rule = /^([^{}]+)\{([^{}]*)\}$/.exec(inner);
    const open = before.lastIndexOf("{");
    if (rule && before.endsWith("}") && open !== -1 && !before.slice(open + 1, -1).includes("}")) {
      // The rule just before: its selector starts after the previous rule's "}", an at-rule's "{" or a ";".
      const selectorStart = Math.max(before.lastIndexOf("}", open), before.lastIndexOf("{", open - 1), before.lastIndexOf(";", open)) + 1;
      const selector = before.slice(selectorStart, open);
      const wanted = new Set(properties(rule[2]!));
      if (selector === rule[1] && properties(before.slice(open + 1, -1)).every((name) => wanted.has(name))) before = before.slice(0, selectorStart);
    }
    out += before + inner;
    at = end;
  }
  return out + css.slice(at);
}

/** Nest a squircle fallback under its identical preceding selector, after the bundler has minified it. */
export function nestSquircleFallbacks(css: string): string {
  if (!css.includes("--sq-")) return css;
  const root = postcss.parse(css);
  const missing = "(not(corner-shape:squircle))and(clip-path:shape(from00,close))";
  root.walkAtRules("supports", (node) => {
    if (node.parent?.type === "rule" || node.params.replace(/\s+/g, "") !== "(corner-shape:squircle)") return;
    const next = node.next();
    if (next?.type !== "atrule" || next.name !== "supports" || next.params.replace(/\s+/g, "") !== missing) return;
    if (node.nodes?.length !== 1 || next.nodes?.length !== 1 ||
        node.nodes[0]?.type !== "rule" || next.nodes[0]?.type !== "rule") return;
    const first = node.nodes[0];
    const second = next.nodes[0];
    if (first.selector !== second.selector || [...first.nodes, ...second.nodes].some((child) => child.type !== "decl")) return;
    const combined = postcss.rule({ selector: first.selector, raws: { before: node.raws.before ?? "", between: "", after: "" } });
    const raws = { before: "", between: "", after: "" };
    combined.append(postcss.atRule({ name: "supports", params: node.params, raws, nodes: first.nodes.map((child) => child.clone()) }));
    combined.append(postcss.atRule({ name: "supports", params: next.params, raws, nodes: second.nodes.map((child) => child.clone()) }));
    node.replaceWith(combined);
    next.remove();
  });
  root.walkAtRules("supports", (node) => {
    if (node.params.replace(/\s+/g, "") !== missing) return;
    if (node.nodes?.length !== 1 || node.nodes[0]?.type !== "rule") return;
    const rule = node.nodes[0];
    const previous = node.prev();
    if (previous?.type !== "rule" || previous.selector !== rule.selector || postcss.list.comma(previous.selector).length !== 1 ||
        rule.nodes.some((child) => child.type !== "decl")) return;
    previous.append(postcss.atRule({ name: "supports", params: node.params, nodes: rule.nodes.map((child) => child.clone()) }));
    node.remove();
  });
  return root.toString();
}

/** Remove redundant colour and squircle fallback wrappers from client CSS. */
export function colorMixFallbacks(): Plugin {
  return {
    name: "ouro-color-mix-fallbacks",
    apply: "build",
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== "asset" || !file.fileName.endsWith(".css")) continue;
        file.source = nestSquircleFallbacks(dropColorMixFallbacks(typeof file.source === "string" ? file.source : new TextDecoder().decode(file.source)));
      }
    },
  };
}
