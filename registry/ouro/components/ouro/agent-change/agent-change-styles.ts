import { devThrow } from "@/registry/ouro/lib/ouro/dev";

interface PaddingLease {
  original: string;
  originalPriority: string;
  applied: string;
  appliedPriority: string;
  owners: Set<ScrollQueue>;
}

export interface ScrollQueue {
  token: symbol;
  receipt: HTMLDivElement;
  pending: Map<HTMLElement, (hidden: boolean) => void>;
  scrolled: Set<HTMLElement>;
  completed: Set<HTMLElement>;
  padding: Map<HTMLElement, PaddingLease>;
  current: HTMLElement | null;
  reduced: boolean;
  finish: () => void;
}

const paddingLeases = new WeakMap<HTMLElement, PaddingLease>();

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

function snapsVertically(scroller: HTMLElement): boolean {
  const axis = getComputedStyle(scroller).scrollSnapType.split(" ")[0];
  return axis === "y" || axis === "block" || axis === "both";
}

export function restoreScrollPadding(queue: ScrollQueue): void {
  for (const [scroller, lease] of queue.padding) {
    lease.owners.delete(queue);
    if (lease.owners.size !== 0) continue;
    if (scroller.style.scrollPaddingBlockStart === lease.applied
      && scroller.style.getPropertyPriority("scroll-padding-block-start") === lease.appliedPriority) {
      scroller.style.setProperty("scroll-padding-block-start", lease.original, lease.originalPriority);
    }
    paddingLeases.delete(scroller);
  }
  queue.padding.clear();
}

export function scrollTarget(queue: ScrollQueue, target: HTMLElement): void {
  const scroller = scrollParent(target);
  let receiptScroller = scroller;
  while (!receiptScroller.contains(queue.receipt) && receiptScroller !== document.documentElement) {
    receiptScroller = scrollParent(receiptScroller);
  }
  const sharesScroller = receiptScroller.contains(queue.receipt);
  const receiptHeight = sharesScroller ? queue.receipt.offsetHeight : 0;
  const bounds = target.getBoundingClientRect();
  const fits = bounds.height + receiptHeight <= receiptScroller.clientHeight;
  // When both cannot fit, let the line scroll away rather than cover the setting's change.
  if (sharesScroller && !fits) queue.receipt.style.position = "static";
  else queue.receipt.style.removeProperty("position");
  const nested = scroller !== receiptScroller;
  const previousStart = target.style.getPropertyValue("scroll-margin-block-start");
  const previousStartPriority = target.style.getPropertyPriority("scroll-margin-block-start");
  const previousEnd = target.style.getPropertyValue("scroll-margin-block-end");
  const previousEndPriority = target.style.getPropertyPriority("scroll-margin-block-end");
  const previousPadding = receiptScroller.style.scrollPaddingBlockStart;
  const previousPriority = receiptScroller.style.getPropertyPriority("scroll-padding-block-start");
  const { scrollMarginBlockStart, scrollMarginBlockEnd } = getComputedStyle(target);
  const padding = getComputedStyle(receiptScroller).scrollPaddingBlockStart;
  const receiptSpace = fits ? receiptHeight : 0;
  // Request breathing room around the highlighted row where the scrollport allows it.
  target.style.setProperty("scroll-margin-block-start", `max(${scrollMarginBlockStart}, ${(nested ? 0 : receiptSpace) + 8}px)`, previousStartPriority);
  target.style.setProperty("scroll-margin-block-end", `max(${scrollMarginBlockEnd}, 8px)`, previousEndPriority);
  let centerSnap = false;
  if (snapsVertically(scroller)) {
    const top = scroller === document.documentElement ? 0 : scroller.getBoundingClientRect().top + scroller.clientTop;
    const bottom = top + scroller.clientHeight;
    const clearTop = sharesScroller && !nested && fits ? Math.max(top, queue.receipt.getBoundingClientRect().bottom) : top;
    centerSnap = bounds.height + (nested ? 0 : receiptSpace) <= scroller.clientHeight && (bounds.top < clearTop || bounds.bottom > bottom);
  }
  const scroll = () => target.scrollIntoView({ block: centerSnap ? "center" : "nearest", inline: "nearest", behavior: queue.reduced ? "instant" : "smooth" });
  try {
    if (centerSnap) {
      // The highlight is removed with the receipt, so the app's snap rows stay unchanged.
      const highlight = target.firstElementChild;
      if (!(highlight instanceof HTMLElement) || highlight.dataset.ouroPart !== "highlight") {
        devThrow(
          "AgentChange",
          "the changed setting has no highlight",
          process.env.NODE_ENV !== "production"
            ? "do not remove AgentChange's highlight from the DOM"
            : // Stryker disable next-line StringLiteral: devThrow ignores its fix in production.
              "",
        );
      }
      highlight.style.scrollSnapAlign = "center none";
      highlight.style.scrollMarginBlockStart = target.style.scrollMarginBlockStart;
      highlight.style.scrollMarginBlockEnd = target.style.scrollMarginBlockEnd;
    }
    if (nested) {
      const holdPadding = fits && receiptSpace > 0 && snapsVertically(receiptScroller);
      receiptScroller.style.scrollPaddingBlockStart = `max(${padding === "auto" ? "0px" : padding}, ${receiptSpace}px)`;
      if (holdPadding) {
        const lease = paddingLeases.get(receiptScroller) ?? {
          original: previousPadding,
          originalPriority: previousPriority,
          applied: previousPadding,
          appliedPriority: previousPriority,
          owners: new Set<ScrollQueue>(),
        };
        if (lease.applied !== previousPadding || lease.appliedPriority !== previousPriority) {
          lease.original = previousPadding;
          lease.originalPriority = previousPriority;
        }
        lease.applied = receiptScroller.style.scrollPaddingBlockStart;
        lease.appliedPriority = receiptScroller.style.getPropertyPriority("scroll-padding-block-start");
        lease.owners.add(queue);
        queue.padding.set(receiptScroller, lease);
        paddingLeases.set(receiptScroller, lease);
      }
      try {
        scroll();
      } finally {
        if (!holdPadding) receiptScroller.style.setProperty("scroll-padding-block-start", previousPadding, previousPriority);
      }
    } else {
      scroll();
    }
  } finally {
    target.style.setProperty("scroll-margin-block-start", previousStart, previousStartPriority);
    target.style.setProperty("scroll-margin-block-end", previousEnd, previousEndPriority);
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
