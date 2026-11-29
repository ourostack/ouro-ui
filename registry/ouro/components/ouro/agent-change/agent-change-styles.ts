import { devThrow } from "@/registry/ouro/lib/ouro/dev";

interface PaddingLease {
  original: string;
  originalPriority: string;
  applied: string;
  owners: Set<ScrollQueue>;
}

export interface ScrollQueue {
  token: symbol;
  receipt: HTMLDivElement;
  pending: Map<HTMLElement, (hidden: boolean) => void>;
  completed: Set<HTMLElement>;
  padding: Map<HTMLElement, PaddingLease>;
  current: HTMLElement | null;
  reduced: boolean;
  finish: () => void;
}

interface ScrollRequest {
  queue: ScrollQueue;
  target: HTMLElement;
  start: (hidden: boolean) => void;
  lock: ScrollLock | null;
  active: boolean;
  scrolled: boolean;
  reduced: boolean;
}

interface ScrollLock {
  current: ScrollRequest | null;
  waiting: ScrollRequest[];
}

const paddingLeases = new WeakMap<HTMLElement, PaddingLease>();
const scrollLocks = new WeakMap<HTMLElement, ScrollLock>();
const scrollRequests = new WeakMap<ScrollQueue, ScrollRequest>();

export function sameSettingValue(first: unknown, second: unknown): boolean {
  if (Object.is(first, second)) return true;
  return Array.isArray(first) && Array.isArray(second)
    && first.length === second.length
    && first.every((value, index) => Object.is(value, second[index]));
}

function overlaps(first: DOMRectReadOnly, second: DOMRectReadOnly): boolean {
  return first.left < second.right - 0.5 && first.right > second.left + 0.5
    && first.top < second.bottom - 0.5 && first.bottom > second.top + 0.5;
}

export function fillsVisibleArea(target: HTMLElement, entry: IntersectionObserverEntry, receipt?: HTMLElement | null): boolean {
  if (!entry.isIntersecting) return false;
  const root = entry.rootBounds;
  let left = root?.left ?? 0;
  let right = root?.right ?? window.innerWidth;
  let top = root?.top ?? 0;
  let bottom = root?.bottom ?? window.innerHeight;
  for (let parent = target.parentElement; parent && parent !== document.documentElement; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const contain = /paint|strict|content/.test(style.contain);
    const clipX = contain || /auto|scroll|hidden|clip/.test(style.overflowX);
    const clipY = contain || /auto|scroll|hidden|clip/.test(style.overflowY);
    if (!clipX && !clipY) continue;
    const bounds = parent.getBoundingClientRect();
    const scaleX = parent.offsetWidth ? bounds.width / parent.offsetWidth : 1;
    const scaleY = parent.offsetHeight ? bounds.height / parent.offsetHeight : 1;
    const x = bounds.left + parent.clientLeft * scaleX;
    const y = bounds.top + parent.clientTop * scaleY;
    if (clipX) {
      left = Math.max(left, x);
      right = Math.min(right, x + parent.clientWidth * scaleX);
    }
    if (clipY) {
      top = Math.max(top, y);
      bottom = Math.min(bottom, y + parent.clientHeight * scaleY);
    }
  }
  const width = Math.max(0, right - left);
  const height = Math.max(0, bottom - top);
  if (width === 0 || height === 0) return false;
  const bounds = entry.boundingClientRect;
  const visible = entry.intersectionRect;
  const measured = target.getBoundingClientRect();
  if (receipt !== undefined && receipt !== null && overlaps(measured, receipt.getBoundingClientRect())) return false;
  const actualWidth = Math.max(0, Math.min(measured.right, right) - Math.max(measured.left, left));
  const actualHeight = Math.max(0, Math.min(measured.bottom, bottom) - Math.max(measured.top, top));
  const style = getComputedStyle(target);
  const margin = Math.max(8, Number.parseFloat(style.scrollMarginBlockStart) || 0, Number.parseFloat(style.scrollMarginBlockEnd) || 0);
  const visibleWidth = bounds.width > width ? actualWidth : visible.width;
  const visibleHeight = bounds.height > height ? actualHeight : visible.height;
  return visibleWidth + (bounds.width > width ? 1 : 0.5) >= Math.min(bounds.width, width)
    && visibleHeight + (bounds.height > height ? margin + 1 : 0.5) >= Math.min(bounds.height, height);
}

function scrollParent(target: HTMLElement): HTMLElement {
  for (let node = target.parentElement; node && node !== document.body; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === "auto" || overflowY === "scroll" || overflowY === "hidden") && node.scrollHeight > node.clientHeight) return node;
  }
  return document.documentElement;
}

function outerScrollParent(target: HTMLElement): HTMLElement | null {
  let outer: HTMLElement | null = null;
  for (let node = target.parentElement; node && node !== document.documentElement; node = node.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(node);
    if ((/auto|scroll|hidden/.test(overflowY) && node.scrollHeight > node.clientHeight)
      || (/auto|scroll|hidden/.test(overflowX) && node.scrollWidth > node.clientWidth)) outer = node;
  }
  const documentScroller = document.scrollingElement;
  if (documentScroller instanceof HTMLElement
    && (documentScroller.scrollHeight > documentScroller.clientHeight || documentScroller.scrollWidth > documentScroller.clientWidth)) {
    outer = documentScroller;
  }
  return outer;
}

function beginScroll(request: ScrollRequest): void {
  const { queue, target } = request;
  if (!request.scrolled || (queue.reduced && !request.reduced)) {
    scrollTarget(queue, target);
    request.scrolled = true;
  }
  request.reduced = queue.reduced;
  request.start(false);
}

function startWaitingScroll(lock: ScrollLock): void {
  while (lock.current === null && lock.waiting.length > 0) {
    const request = lock.waiting.shift()!;
    if (request.queue.current !== request.target || !request.queue.pending.has(request.target)) {
      scrollRequests.delete(request.queue);
      continue;
    }
    lock.current = request;
    request.active = true;
    try {
      beginScroll(request);
    } catch (error) {
      releaseScroll(request.queue, request.target);
      throw error;
    }
  }
}

function requestScroll(queue: ScrollQueue, target: HTMLElement, start: (hidden: boolean) => void): void {
  const previous = scrollRequests.get(queue);
  if (previous?.target === target) {
    previous.start = start;
    if (previous.active) beginScroll(previous);
    return;
  }
  releaseScroll(queue);
  const parent = outerScrollParent(target);
  let lock: ScrollLock | null = null;
  if (parent !== null) {
    lock = scrollLocks.get(parent) ?? { current: null, waiting: [] };
    scrollLocks.set(parent, lock);
  }
  const request: ScrollRequest = { queue, target, start, lock, active: lock === null, scrolled: false, reduced: queue.reduced };
  scrollRequests.set(queue, request);
  if (lock === null) {
    try {
      beginScroll(request);
    } catch (error) {
      scrollRequests.delete(queue);
      throw error;
    }
  }
  else {
    lock.waiting.push(request);
    startWaitingScroll(lock);
  }
}

export function releaseScroll(queue: ScrollQueue, target?: HTMLElement): void {
  const request = scrollRequests.get(queue);
  if (request === undefined || (target !== undefined && request.target !== target)) return;
  scrollRequests.delete(queue);
  const lock = request.lock;
  if (lock === null) return;
  if (lock.current === request) lock.current = null;
  else lock.waiting = lock.waiting.filter((waiting) => waiting !== request);
  startWaitingScroll(lock);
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
      && scroller.style.getPropertyPriority("scroll-padding-block-start") === "") {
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
  const holdPadding = receiptSpace > 0 && snapsVertically(receiptScroller)
    && (nested || overlaps(bounds, queue.receipt.getBoundingClientRect()));
  // Request breathing room around the highlighted row where the scrollport allows it.
  target.style.setProperty("scroll-margin-block-start", `max(${scrollMarginBlockStart}, ${(nested || holdPadding ? 0 : receiptSpace) + 8}px)`, previousStartPriority);
  target.style.setProperty("scroll-margin-block-end", `max(${scrollMarginBlockEnd}, 8px)`, previousEndPriority);
  let centerSnap = false;
  if (snapsVertically(scroller)) {
    const top = scroller === document.documentElement ? 0 : scroller.getBoundingClientRect().top + scroller.clientTop;
    const bottom = top + scroller.clientHeight;
    const clearTop = sharesScroller && !nested && fits ? Math.max(top, queue.receipt.getBoundingClientRect().bottom) : top;
    centerSnap = bounds.height <= scroller.clientHeight && (bounds.top < clearTop || bounds.bottom > bottom);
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
    if (nested || holdPadding) {
      receiptScroller.style.scrollPaddingBlockStart = `max(${padding === "auto" ? "0px" : padding}, ${receiptSpace}px)`;
      if (holdPadding) {
        const lease = paddingLeases.get(receiptScroller) ?? {
          original: previousPadding,
          originalPriority: previousPriority,
          applied: previousPadding,
          owners: new Set<ScrollQueue>(),
        };
        if (lease.applied !== previousPadding || previousPriority !== "") {
          lease.original = previousPadding;
          lease.originalPriority = previousPriority;
        }
        lease.applied = receiptScroller.style.scrollPaddingBlockStart;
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
    requestScroll(queue, target, start);
    return;
  }
}

export function completeScrollTarget(queue: ScrollQueue, target: HTMLElement, token: symbol): void {
  if (queue.token !== token || queue.current !== target) return;
  queue.pending.delete(target);
  queue.completed.add(target);
  queue.current = null;
  releaseScroll(queue, target);
  scrollNext(queue);
}
