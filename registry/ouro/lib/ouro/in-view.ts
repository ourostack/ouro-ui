export { inView, whenInView };

/**
 * Whether an element is far enough on the screen to have been seen: half of it is, or it fills a screen it is taller than.
 *
 * @internal
 */
function inView(entry: IntersectionObserverEntry): boolean {
  if (!entry.isIntersecting) return false;
  if (entry.intersectionRatio >= 0.5) return true;
  return entry.rootBounds !== null && entry.intersectionRect.height >= entry.rootBounds.height - 1;
}

/**
 * Calls `seen` once, when `element` is far enough on the screen to have been seen, or at once where the browser can't
 * say. It returns what stops the wait.
 *
 * @internal
 */
function whenInView(element: Element, seen: () => void): () => void {
  if (typeof IntersectionObserver === "undefined") {
    seen();
    return () => {};
  }
  const observer = new IntersectionObserver(
    (observed) => {
      if (!inView(observed.at(-1)!)) return;
      observer.disconnect();
      seen();
    },
    { threshold: [0, 0.5, 1] },
  );
  observer.observe(element);
  return () => observer.disconnect();
}
