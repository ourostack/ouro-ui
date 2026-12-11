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
  let watchingDocument = false;
  const sizes = new ResizeObserver((entries) => {
    for (const { target, borderBoxSize } of entries) {
      const value = `${Math.round(Math.min(borderBoxSize[0]!.inlineSize, borderBoxSize[0]!.blockSize) * 50) / 100}px`;
      const style = (target as HTMLElement).style;
      if (style.getPropertyValue("--sq-m") !== value) style.setProperty("--sq-m", value);
    }
  });
  const take = (element: Element) => sizes.observe(element);
  const drop = (element: Element) => sizes.unobserve(element);
  const visit = (node: Node, fn: (element: Element) => void): void => {
    if (!(node instanceof Element)) return;
    if (node.matches(selector)) fn(node);
    node.querySelectorAll(selector).forEach(fn);
  };
  const onLoad = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    if (target?.localName === "link") read();
  };
  const read = (): void => {
    const listed = getComputedStyle(document.documentElement).getPropertyValue("--sq-hosts").trim();
    if (!listed || listed === selector) return;
    selector = listed;
    document.querySelectorAll(selector).forEach(take);
    if (!watchingDocument) {
      watchingDocument = true;
      added.disconnect();
      added.observe(document, { childList: true, subtree: true });
      document.removeEventListener("load", onLoad, true);
    }
  };
  const added = new MutationObserver((records) => {
    if (!selector) {
      for (const record of records) {
        for (const node of Array.from(record.addedNodes)) {
          if (node instanceof Element && (node.localName === "style" || node.localName === "link")) {
            read();
            return;
          }
        }
      }
      return;
    }
    for (const record of records) {
      for (const node of Array.from(record.removedNodes)) visit(node, drop);
      for (const node of Array.from(record.addedNodes)) visit(node, take);
    }
  });
  read();
  if (!watchingDocument) {
    const target = document.head ?? document.documentElement;
    if (target) added.observe(target, { childList: true });
    document.addEventListener("load", onLoad, true);
  }
  return () => {
    added.disconnect();
    sizes.disconnect();
    document.removeEventListener("load", onLoad, true);
  };
}
