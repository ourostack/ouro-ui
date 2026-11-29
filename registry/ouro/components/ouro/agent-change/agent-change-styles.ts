export interface ScrollQueue {
  token: symbol;
  receipt: HTMLDivElement;
  pending: Map<HTMLElement, (hidden: boolean) => void>;
  scrolled: Set<HTMLElement>;
  completed: Set<HTMLElement>;
  current: HTMLElement | null;
  reduced: boolean;
  finish: () => void;
}

export function sameSettingValue(first: unknown, second: unknown): boolean {
  if (Object.is(first, second)) return true;
  return Array.isArray(first) && Array.isArray(second)
    && first.length === second.length
    && first.every((value, index) => Object.is(value, second[index]));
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
  let receiptScroller = scroller;
  while (!receiptScroller.contains(queue.receipt) && receiptScroller !== document.documentElement) {
    receiptScroller = scrollParent(receiptScroller);
  }
  const sharesScroller = receiptScroller.contains(queue.receipt);
  const receiptHeight = sharesScroller ? queue.receipt.offsetHeight : 0;
  const fits = target.getBoundingClientRect().height + receiptHeight <= receiptScroller.clientHeight;
  // When both cannot fit, let the line scroll away rather than cover the setting's change.
  if (sharesScroller && !fits) queue.receipt.style.position = "static";
  else queue.receipt.style.removeProperty("position");
  const nested = scroller !== receiptScroller;
  const previousStart = target.style.scrollMarginBlockStart;
  const previousEnd = target.style.scrollMarginBlockEnd;
  const previousPadding = receiptScroller.style.scrollPaddingBlockStart;
  const { scrollMarginBlockStart, scrollMarginBlockEnd } = getComputedStyle(target);
  const padding = getComputedStyle(receiptScroller).scrollPaddingBlockStart;
  const receiptSpace = fits ? receiptHeight : 0;
  // Request breathing room around the highlighted row where the scrollport allows it.
  target.style.scrollMarginBlockStart = `max(${scrollMarginBlockStart}, ${(nested ? 0 : receiptSpace) + 8}px)`;
  target.style.scrollMarginBlockEnd = `max(${scrollMarginBlockEnd}, 8px)`;
  const scroll = () => target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: queue.reduced ? "instant" : "smooth" });
  try {
    if (nested) {
      receiptScroller.style.scrollPaddingBlockStart = `max(${padding === "auto" ? "0px" : padding}, ${receiptSpace}px)`;
      try {
        scroll();
      } finally {
        receiptScroller.style.scrollPaddingBlockStart = previousPadding;
      }
    } else {
      scroll();
    }
  } finally {
    target.style.scrollMarginBlockStart = previousStart;
    target.style.scrollMarginBlockEnd = previousEnd;
  }
}

export function scrollNext(queue: ScrollQueue): void {
  for (;;) {
    const next = queue.pending.entries().next().value;
    queue.current = next?.[0] ?? null;
    if (next === undefined) {
      queue.finish();
      return;
    }
    const [target, start] = next;
    if (target.getClientRects().length === 0 || getComputedStyle(target).visibility === "hidden") {
      queue.pending.delete(target);
      queue.completed.add(target);
      queue.current = null;
      start(true);
      continue;
    }
    if (!queue.scrolled.has(target)) {
      queue.scrolled.add(target);
      scrollTarget(queue, target);
    }
    start(false);
    return;
  }
}

export function completeScrollTarget(queue: ScrollQueue, target: HTMLElement, token: symbol): void {
  if (queue.token !== token || queue.current !== target) return;
  queue.pending.delete(target);
  queue.completed.add(target);
  queue.current = null;
  scrollNext(queue);
}
