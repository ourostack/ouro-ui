export { watchSquircleHosts };

/**
 * Keeps `--sq-m`, half the shorter side, on squircle hosts in engines that draw corners with `clip-path: shape()`.
 * A percentage radius there resolves per axis, so a short box would get elliptical corners where `corner-shape` gives circles;
 * the plugin reads `--sq-m` as the radius cap, and `50%` until it is written. It also keeps the physical border-box dimensions
 * on hosts whose absolute radii need CSS's shared overlap factor. The plugin lists the hosts in `--sq-hosts`.
 *
 * Internal: loaded only by engines without `corner-shape`.
 *
 * @example
 * if (!CSS.supports("corner-shape", "squircle")) import("./squircle-size").then((m) => m.watchSquircleHosts());
 *
 * @claim "It also keeps the physical border-box dimensions on hosts whose absolute radii need CSS's shared overlap factor." registry/ouro/lib/ouro/squircle-size.test.tsx verify:testExists(registry/ouro/lib/ouro/squircle-size.test.tsx::watchSquircleHosts > keeps physical border-box dimensions for normalized hosts, including vertical writing modes)
 */
function watchSquircleHosts(): () => void {
  let selector = "";
  let normalizedSelector = "";
  const sizes = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const { target, borderBoxSize } = entry;
      const box = borderBoxSize[0]!;
      const value = `${Math.round(Math.min(box.inlineSize, box.blockSize) * 50) / 100}px`;
      const style = (target as HTMLElement).style;
      if (style.getPropertyValue("--sq-m") !== value) style.setProperty("--sq-m", value);
      if (!normalizedSelector || !(target as Element).matches(normalizedSelector)) continue;
      const content = entry.contentBoxSize[0]!;
      const { width: contentWidth, height: contentHeight } = entry.contentRect;
      const horizontal = Math.abs(content.inlineSize - contentWidth) + Math.abs(content.blockSize - contentHeight);
      const vertical = Math.abs(content.inlineSize - contentHeight) + Math.abs(content.blockSize - contentWidth);
      const inlineIsWidth = horizontal === vertical
        ? Math.abs(box.inlineSize - (target as HTMLElement).offsetWidth) + Math.abs(box.blockSize - (target as HTMLElement).offsetHeight) <= Math.abs(box.blockSize - (target as HTMLElement).offsetWidth) + Math.abs(box.inlineSize - (target as HTMLElement).offsetHeight)
        : horizontal < vertical;
      const width = `${inlineIsWidth ? box.inlineSize : box.blockSize}px`;
      const height = `${inlineIsWidth ? box.blockSize : box.inlineSize}px`;
      if (style.getPropertyValue("--sq-box-w") !== width) style.setProperty("--sq-box-w", width);
      if (style.getPropertyValue("--sq-box-h") !== height) style.setProperty("--sq-box-h", height);
      if (style.getPropertyValue("--sq-ready") !== "1") style.setProperty("--sq-ready", "1");
    }
  });
  const hosts = new Set<Element>();
  const visit = (nodes: NodeList, fn: (element: Element) => void): void => {
    const match = selector || "style,link[rel=stylesheet]";
    nodes.forEach((node) => {
      if (!(node instanceof Element)) return;
      if (node.matches(match)) fn(node);
      node.querySelectorAll(match).forEach(fn);
    });
  };
  const take = (element: Element) => {
    hosts.add(element);
    sizes.observe(element);
  };
  // A removed host is found by what stayed in the set and left the document, so a removal costs no subtree query.
  const sweep = (): void => {
    for (const element of hosts) {
      if (element.isConnected) continue;
      hosts.delete(element);
      sizes.unobserve(element);
    }
  };
  const read = (): void => {
    const rootStyle = getComputedStyle(document.documentElement);
    const listed = rootStyle.getPropertyValue("--sq-hosts").trim();
    const normalized = rootStyle.getPropertyValue("--sq-normalized-hosts").trim();
    if (!listed || (listed === selector && normalized === normalizedSelector)) return;
    selector = listed;
    normalizedSelector = normalized;
    document.querySelectorAll(selector).forEach(take);
    if (normalizedSelector) document.querySelectorAll(normalizedSelector).forEach(take);
    added.observe(document, { childList: true, subtree: true });
    document.removeEventListener("load", onLoad, true);
  };
  // Images, frames and preloaded scripts fire load too; only a stylesheet link (the one target with that rel) can bring the list, so only it reads styles.
  const onLoad = (event: Event): void => {
    if ((event.target as HTMLLinkElement).rel === "stylesheet") read();
  };
  const added = new MutationObserver((records) => {
    for (const { addedNodes, removedNodes } of records) {
      if (!selector) visit(addedNodes, read);
      else {
        if (removedNodes.length > 0) sweep();
        visit(addedNodes, take);
      }
    }
  });
  read();
  if (!selector) {
    added.observe(document.head ?? document.documentElement, { childList: true });
    document.addEventListener("load", onLoad, true);
  }
  return () => {
    added.disconnect();
    sizes.disconnect();
    document.removeEventListener("load", onLoad, true);
  };
}
