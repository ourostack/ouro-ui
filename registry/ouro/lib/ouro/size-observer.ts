/**
 * Watches the size of elements, like a `ResizeObserver`, but holds its callback while a
 * `Resizable` is being dragged around them and runs it once when the drag ends. A drag changes
 * the size of everything inside the panels every frame, so a component that measures and sets
 * state on each notification re-renders its whole subtree per frame; what it measures is
 * settled when the drag ends.
 *
 * Internal: Ouro UI components use it; apps don't need to.
 *
 * @example
 * useLayoutEffect(() => observeSize([viewport, head], fill), []);
 */
export function observeSize(targets: Element | Element[], callback: () => void): () => void {
  const list = Array.isArray(targets) ? targets : [targets];
  const resizing = () => list.some((target) => target.closest("[data-ouro-resizing]") !== null);
  let pending = false;
  const entry = {
    flush: () => {
      if (!pending || resizing()) return;
      pending = false;
      callback();
    },
  };
  const observer = new ResizeObserver(() => {
    if (resizing()) {
      pending = true;
      return;
    }
    pending = false;
    callback();
  });
  for (const target of list) observer.observe(target);
  held.add(entry);
  watchDrags();
  return () => {
    observer.disconnect();
    held.delete(entry);
    if (held.size === 0) {
      drags?.disconnect();
      drags = null;
    }
  };
}

const held = new Set<{ flush: () => void }>();
let drags: MutationObserver | null = null;

function watchDrags() {
  // One observer for the page: the drag ends when the attribute leaves the group.
  drags ??= new MutationObserver(() => {
    for (const entry of [...held]) entry.flush();
  });
  drags.observe(document, { attributes: true, attributeFilter: ["data-ouro-resizing"], subtree: true });
}
