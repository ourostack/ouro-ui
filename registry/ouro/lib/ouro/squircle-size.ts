export { watchSquircleHosts };

/**
 * Keeps `--sq-m`, half the shorter side, on squircle hosts in engines that draw corners with `clip-path: shape()`.
 * A percentage radius there resolves per axis, so a short box would get elliptical corners where `corner-shape` gives circles;
 * the plugin reads `--sq-m` as the radius cap, and `50%` until it is written. The plugin lists the hosts in `--sq-hosts`.
 *
 * Internal: loaded only by engines without `corner-shape`.
 *
 * @example
 * if (!CSS.supports("corner-shape", "squircle")) import("./squircle-size").then((m) => m.watchSquircleHosts());
 */
function watchSquircleHosts(): () => void {
  let selector = "";
  const sizes = new ResizeObserver((entries) => {
    for (const { target, borderBoxSize } of entries) {
      const value = `${Math.round(Math.min(borderBoxSize[0]!.inlineSize, borderBoxSize[0]!.blockSize) * 50) / 100}px`;
      const style = (target as HTMLElement).style;
      // Stryker disable next-line ConditionalExpression,EqualityOperator,StringLiteral: writing an unchanged value is a no-op the observer never sees again, so only the redundant write differs
      if (style.getPropertyValue("--sq-m") !== value) style.setProperty("--sq-m", value);
    }
  });
  const take = (element: Element) => sizes.observe(element);
  const read = (): void => {
    const listed = getComputedStyle(document.documentElement).getPropertyValue("--sq-hosts");
    // Stryker disable next-line ConditionalExpression,EqualityOperator,BooleanLiteral: only an empty list equals the empty selector, and querying it throws into the catch below, the same outcome as returning
    if (listed === selector) return;
    try {
      document.querySelectorAll(listed).forEach(take);
    } catch {
      return;
    }
    selector = listed;
  };
  const added = new MutationObserver((records) => {
    if (!selector) read();
    if (!selector) return;
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        if (!(node instanceof Element)) continue;
        if (node.matches(selector)) take(node);
        node.querySelectorAll(selector).forEach(take);
      }
    }
  });
  read();
  added.observe(document, { childList: true, subtree: true });
  return () => {
    added.disconnect();
    sizes.disconnect();
  };
}
