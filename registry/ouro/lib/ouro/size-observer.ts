export { observeSize };

// The export list comes first because the shadcn CLI drops comments before a file's
// first statement, which would take the JSDoc below with it.

/**
 * Watches the size of elements, like a `ResizeObserver`, but holds its callback while a
 * `Resizable` is being dragged around them and runs it once when the drag ends. A drag resizes the
 * panels' contents on the frames it runs, so a component that measures and sets state on a
 * notification re-renders its subtree during the drag; what it measures is settled when the
 * drag ends.
 *
 * Internal: Ouro UI components use it; apps don't need to.
 *
 * @example
 * useLayoutEffect(() => observeSize([viewport, head], fill), []);
 */
function observeSize(targets: Element | Element[], callback: (entries: ResizeObserverEntry[]) => void): (() => void) & { add: (target: Element) => void } {
  const list = Array.isArray(targets) ? targets : [targets];
  const resizing = () => list.some((target) => target.closest("[data-ouro-resizing]") !== null);
  // What the observer last reported, so a held notification reaches the callback whole when the drag ends.
  const held = new Map<Element, ResizeObserverEntry>();
  const entry = {
    flush: () => {
      if (!held.size || resizing()) return;
      const entries = [...held.values()];
      held.clear();
      callback(entries);
    },
  };
  const observer = new ResizeObserver((entries) => {
    if (resizing()) {
      // Each target keeps its latest entry.
      for (const e of entries) held.set(e.target, e);
      return;
    }
    // Stryker disable next-line CallExpression: a drag's end flushes before a report can arrive, so held is already empty here; this only guards a stale delivery.
    held.clear();
    callback(entries);
  });
  for (const target of list) observer.observe(target);
  waiting.add(entry);
  const watcher = watchDrags();
  const stop = () => {
    observer.disconnect();
    waiting.delete(entry);
    if (waiting.size === 0) {
      watcher.disconnect();
      drags = null;
    }
  };
  // Watching more targets with the same observer, for a set that grows as elements mount.
  return Object.assign(stop, { add: (target: Element) => observer.observe(target) });
}

const waiting = new Set<{ flush: () => void }>();
let drags: MutationObserver | null = null;

function watchDrags() {
  // One observer for the page: the drag ends when the attribute leaves the group.
  drags ??= new MutationObserver(() => {
    for (const entry of [...waiting]) entry.flush();
  });
  drags.observe(document, { attributes: true, attributeFilter: ["data-ouro-resizing"], subtree: true });
  return drags;
}
