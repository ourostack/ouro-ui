export { keepClear, KEEP_CLEAR_GAP };

/** How far above a control a kept-clear element sits, in px. */
const KEEP_CLEAR_GAP = 8;

/**
 * Keeps an element fixed at the bottom of the window, such as the toasts' viewport, clear of the
 * elements `selector` matches: one on screen in the lower half of the window, across the element's
 * column, lifts the element to sit 8px above it, and the element comes back down when it goes. It
 * measures again when the page changes outside the element (an element added, removed, restyled or
 * moved) and when the window resizes. Returns what lets go of the page and the window.
 *
 * @claim "lifts the element to sit 8px above it" registry/ouro/lib/ouro/keep-clear.test.ts verify:testExists(registry/ouro/lib/ouro/keep-clear.test.ts::keepClear > lifts the element above a matched control under it, and lets it back down when the control goes)
 * @claim "It measures again when the page" registry/ouro/lib/ouro/keep-clear.test.ts verify:testExists(registry/ouro/lib/ouro/keep-clear.test.ts::keepClear > measures again when the window resizes)
 * @claim "Returns what lets go of the" registry/ouro/lib/ouro/keep-clear.test.ts verify:testExists(registry/ouro/lib/ouro/keep-clear.test.ts::keepClear > lets go of the page and the window when released)
 */
function keepClear(element: HTMLElement, selector: string): () => void {
  const tolerance = 0.01;
  const probes = new WeakSet<Node>();
  const measureRest = () => {
    if (!element.style.bottom) return document.documentElement.clientHeight - element.getBoundingClientRect().bottom;
    const probe = element.cloneNode(false) as HTMLElement;
    probe.style.removeProperty("bottom");
    probe.style.setProperty("visibility", "hidden", "important");
    probes.add(probe);
    const parent = element.parentNode;
    if (!parent) return document.documentElement.clientHeight - element.getBoundingClientRect().bottom;
    parent.insertBefore(probe, element.nextSibling);
    try {
      return document.documentElement.clientHeight - probe.getBoundingClientRect().bottom;
    } finally {
      probe.remove();
    }
  };
  let rest = 0;
  let measured = false;
  const place = (refreshRest = false) => {
    if (!measured || refreshRest || !element.style.bottom) {
      rest = measureRest();
      measured = true;
    }
    const column = element.getBoundingClientRect();
    const height = document.documentElement.clientHeight;
    let lift = 0;
    for (const control of document.querySelectorAll(selector)) {
      const box = control.getBoundingClientRect();
      if (!control.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || box.top < height / 2 || box.right <= column.left || box.left >= column.right) continue;
      lift = Math.max(lift, height - box.top + KEEP_CLEAR_GAP);
    }
    const wanted = lift > rest ? lift : null;
    const held = element.style.bottom ? Number.parseFloat(element.style.bottom) : null;
    if (wanted !== null && (held === null || Math.abs(held - wanted) >= tolerance)) {
      element.style.bottom = `${wanted}px`;
    } else if (wanted === null && held !== null) {
      element.style.removeProperty("bottom");
    }
  };
  // The element's own changes, its lift among them, are not the page's: measuring on them would never end.
  const page = new MutationObserver((records) => {
    const changedRestingPosition = records.some((record) => {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (target?.closest("style, link[rel~='stylesheet']")) return true;
      if (
        record.type === "attributes" &&
        (record.attributeName === "class" || (record.attributeName === "style" && record.target !== element)) &&
        record.target instanceof Element &&
        (record.target === element || record.target.contains(element))
      ) return true;
      return [...record.addedNodes, ...record.removedNodes].some(
        (node) => node instanceof Element && (node.matches("style, link[rel~='stylesheet']") || node.querySelector("style, link[rel~='stylesheet']")),
      );
    });
    if (changedRestingPosition) place(true);
    if (
      records.some((record) => {
        const nodes = [...record.addedNodes, ...record.removedNodes];
        const probeMutation = record.type === "childList" && nodes.length > 0 && nodes.every((node) => probes.has(node));
        return !element.contains(record.target) && !probeMutation;
      })
    ) place();
  });
  const stylesheetLoaded = (event: Event) => {
    if (!(event.target instanceof HTMLLinkElement) || !event.target.relList.contains("stylesheet")) return;
    place(true);
  };
  const resized = () => place(true);
  page.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
  document.addEventListener("load", stylesheetLoaded, true);
  addEventListener("resize", resized);
  // With nothing to keep clear of there is nothing to measure, so mounting reads no layout.
  if (document.querySelector(selector)) place();
  return () => {
    page.disconnect();
    document.removeEventListener("load", stylesheetLoaded, true);
    removeEventListener("resize", resized);
  };
}
