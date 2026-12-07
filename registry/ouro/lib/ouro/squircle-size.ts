export { watchSquircleHosts };

import { observeSize } from "@/registry/ouro/lib/ouro/size-observer";

// Pseudo-elements are the layers' own rules; state pseudo-classes only restyle a host that already matches without them.
const PSEUDO_ELEMENT = /::|:(?:before|after)(?![\w-])/;
const STATE = /:(?:hover|focus-visible|focus-within|focus|active)(?![\w-])/g;

/** The selectors of the rules that clip a host in the fallback, read from the page's stylesheets. */
function hostSelectors(rules: CSSRuleList, found: Set<string>): void {
  for (const rule of Array.from(rules)) {
    if (rule instanceof CSSStyleRule) {
      if (!rule.style.getPropertyValue("--sq-clip") || PSEUDO_ELEMENT.test(rule.selectorText)) continue;
      const selector = rule.selectorText.replace(STATE, "");
      try {
        document.createDocumentFragment().querySelector(selector);
        found.add(selector);
      } catch {
        // A selector this engine cannot parse matches nothing here either.
      }
    } else if ("cssRules" in rule) hostSelectors((rule as CSSGroupingRule).cssRules, found);
  }
}

/**
 * Writes `--sq-m`, half the shorter side of each squircle host, in the engines that draw corners with `clip-path: shape()`.
 * A percentage radius there resolves per axis, so a short box would get elliptical corners where `corner-shape` gives circles;
 * the plugin reads `--sq-m` as the radius cap, and `50%` until it is written. One shared size observer watches every host, and
 * mounted nodes are matched in a batch per mutation callback, which runs before the frame paints.
 *
 * Internal: loaded only by engines without `corner-shape`.
 *
 * @example
 * if (!CSS.supports("corner-shape", "squircle")) import("@/registry/ouro/lib/ouro/squircle-size").then((m) => m.watchSquircleHosts());
 */
function watchSquircleHosts(): () => void {
  let selector = "";
  let sheets = -1;
  const seen = new WeakSet<Element>();
  const stop = observeSize([], (entries) => {
    for (const { target, borderBoxSize } of entries) {
      const box = target.getBoundingClientRect();
      const size = borderBoxSize?.[0] ? Math.min(borderBoxSize[0].inlineSize, borderBoxSize[0].blockSize) : Math.min(box.width, box.height);
      const value = `${Math.round(size * 50) / 100}px`;
      const style = (target as HTMLElement).style;
      if (style.getPropertyValue("--sq-m") !== value) style.setProperty("--sq-m", value);
    }
  });
  const take = (element: Element) => {
    if (seen.has(element)) return;
    seen.add(element);
    stop.add(element);
  };
  const scan = (): void => {
    if (sheets === document.styleSheets.length) return;
    sheets = document.styleSheets.length;
    const found = new Set<string>();
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        hostSelectors(sheet.cssRules, found);
      } catch {
        // A cross-origin sheet is unreadable and holds none of Ouro's rules.
      }
    }
    selector = [...found].join(",");
    if (selector) document.querySelectorAll(selector).forEach(take);
  };
  const added = new MutationObserver((records) => {
    scan();
    if (!selector) return;
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        if (!(node instanceof Element)) continue;
        if (node.matches(selector)) take(node);
        node.querySelectorAll(selector).forEach(take);
      }
    }
  });
  scan();
  added.observe(document, { childList: true, subtree: true });
  return () => {
    added.disconnect();
    stop();
  };
}
