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
function observeSize(targets: Element | Element[], callback: (entries: ResizeObserverEntry[]) => void): () => void {
  const list = Array.isArray(targets) ? targets : [targets];
  const resizing = () => list.some((target) => target.closest("[data-ouro-resizing]") !== null);
  // What the observer last reported, so a held notification reaches the callback whole when the drag ends.
  let held: ResizeObserverEntry[] | null = null;
  const entry = {
    flush: () => {
      if (!held || resizing()) return;
      const entries = held;
      held = null;
      callback(entries);
    },
  };
  const observer = new ResizeObserver((entries) => {
    if (resizing()) {
      // Each target keeps its latest entry.
      held = [...(held ?? []).filter((old) => !entries.some((entry) => entry.target === old.target)), ...entries];
      return;
    }
    held = null;
    callback(entries);
  });
  for (const target of list) observer.observe(target);
  waiting.add(entry);
  const watcher = watchDrags();
  return () => {
    observer.disconnect();
    waiting.delete(entry);
    if (waiting.size === 0) {
      watcher.disconnect();
      drags = null;
    }
  };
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
