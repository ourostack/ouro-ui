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
  const doc = document;
  let selector = "";
  const sizes = new ResizeObserver((entries) => {
    for (const { target, borderBoxSize: [box] } of entries) {
      const value = `${Math.round(Math.min(box!.inlineSize, box!.blockSize) * 50) / 100}px`;
      const style = (target as HTMLElement).style;
      if (style.getPropertyValue("--sq-m") !== value) style.setProperty("--sq-m", value);
    }
  });
  const visit = (nodes: NodeList, fn: (element: Element) => void, match = selector): void => {
    for (const node of nodes) {
      if (node instanceof Element) {
        if (node.matches(match)) fn(node);
        for (const hit of node.querySelectorAll(match)) fn(hit);
      }
    }
  };
  const read = (): void => {
    const listed = getComputedStyle(doc.documentElement).getPropertyValue("--sq-hosts").trim();
    if (!listed || listed === selector) return;
    selector = listed;
    for (const element of doc.querySelectorAll(selector)) sizes.observe(element);
    added.observe(doc, { childList: true, subtree: true });
    doc.removeEventListener("load", read, true);
  };
  const added = new MutationObserver((records) => {
    for (const { addedNodes, removedNodes } of records) {
      if (!selector) {
        visit(addedNodes, read, "style,link[rel=stylesheet]");
      } else {
        visit(removedNodes, (element) => sizes.unobserve(element));
        visit(addedNodes, (element) => sizes.observe(element));
      }
    }
  });
  read();
  if (!selector) {
    if (doc.head) added.observe(doc.head, { childList: true });
    doc.addEventListener("load", read, true);
  }
  return () => {
    added.disconnect();
    sizes.disconnect();
    doc.removeEventListener("load", read, true);
  };
}
