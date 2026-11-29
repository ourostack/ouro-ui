export interface ScrollQueue {
  token: symbol;
  receipt: HTMLDivElement;
  pending: Map<HTMLElement, () => void>;
  scrolled: Set<HTMLElement>;
  completed: Set<HTMLElement>;
  current: HTMLElement | null;
  reduced: boolean;
  finish: () => void;
}

function scrollParent(target: HTMLElement): HTMLElement {
  for (let node = target.parentElement; node && node !== document.body; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === "auto" || overflowY === "scroll" || overflowY === "hidden") && node.scrollHeight > node.clientHeight) return node;
  }
  return document.documentElement;
}

export function scrollTarget(queue: ScrollQueue, target: HTMLElement): void {
  const scroller = scrollParent(target);
  const sharesScroller = scroller.contains(queue.receipt);
  const receiptHeight = sharesScroller ? queue.receipt.offsetHeight : 0;
  const fits = target.getBoundingClientRect().height + receiptHeight <= scroller.clientHeight;
  // When both cannot fit, let the line scroll away rather than cover the setting's change.
  if (sharesScroller && !fits) queue.receipt.style.position = "static";
  else queue.receipt.style.removeProperty("position");
  const previous = target.style.scrollMarginBlockStart;
  const margin = getComputedStyle(target).scrollMarginBlockStart;
  target.style.scrollMarginBlockStart = `max(${margin}, ${fits ? receiptHeight : 0}px)`;
  try {
    target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: queue.reduced ? "instant" : "smooth" });
  } finally {
    target.style.scrollMarginBlockStart = previous;
  }
}

export function scrollNext(queue: ScrollQueue): void {
  const next = queue.pending.entries().next().value;
  queue.current = next?.[0] ?? null;
  if (next === undefined) {
    queue.finish();
    return;
  }
  const [target, start] = next;
  if (!queue.scrolled.has(target)) {
    queue.scrolled.add(target);
    scrollTarget(queue, target);
  }
  start();
}

export function completeScrollTarget(queue: ScrollQueue, target: HTMLElement, token: symbol): void {
  if (queue.token !== token || queue.current !== target) return;
  queue.pending.delete(target);
  queue.completed.add(target);
  queue.current = null;
  scrollNext(queue);
}
