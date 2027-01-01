"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type JSX, type ReactNode, type RefObject } from "react";
import { Stack } from "@/registry/ouro/components/ouro/stack/stack";
import { fillColors, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { pressOrigin, type PressOrigin } from "@/registry/ouro/lib/ouro/press-origin";
import { rubberband, spring, type SpringHandle } from "@/registry/ouro/lib/ouro/spring";
import { pageThemeColor } from "@/registry/ouro/lib/ouro/theme-color";
import { TouchTarget } from "@/registry/ouro/lib/ouro/touch-target";
import { useMediaQuery } from "@/registry/ouro/lib/ouro/use-media-query";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";
import { visibleAnimation } from "@/registry/ouro/lib/ouro/visible-animation";

/** How far a finger pulls, in px, before letting go refreshes. */
const PULL = 96;
/** The room the symbol has to follow a pull: it is just clear of the bar when letting go refreshes. */
const PULL_ROOM = 200;

const columnClass = "min-w-0 [:where(&>[data-slot=badge],&>[data-slot=button])]:w-fit";
const insetClass =
  "pt-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] " +
  "pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))]";
// A row fills the width, so it is the row's words that keep clear of the window's edge, and everything's that clear a notch.
// On every column of the page, not on those inside a card, a row or an app's own part.
const edgeClass =
  "pb-[env(safe-area-inset-bottom,0px)] " +
  "[&_[data-slot=stack]:not(:is([data-slot=card],[data-slot=item],[data-slot=ouro-screen-slot])_*)>[data-slot=item]]:pl-[max(1rem,env(safe-area-inset-left,0px))] " +
  "[&_[data-slot=stack]:not(:is([data-slot=card],[data-slot=item],[data-slot=ouro-screen-slot])_*)>[data-slot=item]]:pr-[max(1rem,env(safe-area-inset-right,0px))] " +
  "[&_[data-slot=stack]:not(:is([data-slot=card],[data-slot=item],[data-slot=ouro-screen-slot])_*)>:not([data-slot=stack],[data-slot=item],[data-slot=separator],[data-slot=aspect-ratio],[data-slot=ouro-screen-slot])]:ml-[env(safe-area-inset-left,0px)] " +
  "[&_[data-slot=stack]:not(:is([data-slot=card],[data-slot=item],[data-slot=ouro-screen-slot])_*)>:not([data-slot=stack],[data-slot=item],[data-slot=separator],[data-slot=aspect-ratio],[data-slot=ouro-screen-slot])]:mr-[env(safe-area-inset-right,0px)]";

function RefreshSymbol(): JSX.Element {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-ouro-5">
      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
    </svg>
  );
}

function BusySymbol(): JSX.Element {
  return (
    <svg
      ref={visibleAnimation}
      data-slot="ouro-screen-page-spinner"
      data-ouro-spinner=""
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className="size-ouro-5 animate-[ouro-spin_0.8s_linear_infinite] motion-reduce:animate-[ouro-pulse_1.6s_ease-in-out_infinite]"
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" opacity="0.25" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Holds something of the document's own for as long as a page shows, and then puts back what was there. While one page replaces
 * another both can hold it: the one that came last has its way, whichever leaves first. What somebody else has set since stays.
 */
function holder(read: () => string, write: (value: string) => void): (value: string) => () => void {
  const holding: { value: string }[] = [];
  let before = "";
  return (value) => {
    if (holding.length === 0) before = read();
    const own = { value };
    holding.push(own);
    write(value);
    // Read back, as the document can keep it in another form.
    const kept = read();
    return () => {
      const newest = holding.at(-1) === own;
      holding.splice(holding.indexOf(own), 1);
      if (newest && read() === kept) write(holding.at(-1)?.value ?? before);
    };
  };
}

const rootStyle = (name: string) => holder(() => document.documentElement.style.getPropertyValue(name), (value) => document.documentElement.style.setProperty(name, value));
const holdTitle = holder(() => document.title, (title) => { document.title = title; });
const holdOverscroll = rootStyle("overscroll-behavior-y");
const holdScrollPadding = rootStyle("scroll-padding-top");

/** The window's title, its colour, and the room the bar takes at the top of what scrolls. */
function useDocument(bar: RefObject<HTMLElement | null>, { title, fill, refreshable }: { title: string; fill: string | undefined; refreshable: boolean }): void {
  useEffect(() => holdTitle(title), [title]);
  useEffect(() => pageThemeColor(bar.current!, fill), [bar, fill]);
  // A pull is the page's own, so the browser's pull to reload is off.
  useEffect(() => refreshable ? holdOverscroll("contain") : undefined, [refreshable]);
  useEffect(() => {
    const element = bar.current!;
    let release: (() => void) | undefined;
    const sized = new ResizeObserver(() => {
      release?.();
      const height = `${element.offsetHeight}px`;
      release = holdScrollPadding(height);
      element.style.setProperty("--ouro-screen-bar-height", height);
    });
    sized.observe(element);
    return () => {
      sized.disconnect();
      release?.();
    };
  }, [bar]);
}

/** Whether a downward touch is for something in the page: a scroller that is scrolled down, or what a finger drags. */
function takesTouch(target: Element, page: Element): boolean {
  for (let element = target; element !== page; element = element.parentElement!) {
    if (element.scrollTop > 0 || !/auto|manipulation|pan-y|pan-down/.test(getComputedStyle(element).touchAction)) return true;
  }
  return false;
}

/** Touch pulls the page down to refresh it: one finger, downward, from the very top. */
function usePull(page: RefObject<HTMLElement | null>, symbol: RefObject<HTMLElement | null>, { on, busy, reduced, refresh }: { on: boolean; busy: boolean; reduced: boolean; refresh: () => void }): void {
  const live = useRef({ busy, reduced, refresh });
  useLayoutEffect(() => { live.current = { busy, reduced, refresh }; });
  useEffect(() => {
    if (!on) return;
    const root = page.current!;
    const moved = symbol.current!;
    let from: { x: number; y: number } | null = null;
    let pulled: number | null = null;
    let shown = 0;
    let settling: SpringHandle | undefined;
    const show = (distance: number) => {
      shown = distance;
      moved.style.transform = `translateY(${distance}px)`;
      moved.style.visibility = distance > 0 ? "visible" : "hidden";
    };
    const finish = (far: boolean) => {
      from = null;
      if (pulled === null) return;
      const asked = far && pulled >= PULL;
      pulled = null;
      moved.removeAttribute("data-armed");
      settling = spring({ from: shown, to: 0, onUpdate: show, element: moved, reduced: live.current.reduced });
      if (asked) live.current.refresh();
    };
    const lost = ({ type, target }: Event) => {
      if (!(target as Element).isConnected) finish(type === "touchend");
    };
    const start = ({ touches, target }: TouchEvent) => {
      finish(false);
      // Zoomed in, a finger moves what the window shows of the page, also at its top.
      if (touches.length > 1 || live.current.busy || window.scrollY > 0 || window.visualViewport!.scale > 1 || takesTouch(target as Element, root)) return;
      from = { x: touches[0]!.clientX, y: touches[0]!.clientY };
      // A touch stays with what it started on, and doesn't reach the page any more once an update has removed that.
      for (const type of ["touchend", "touchcancel"]) target!.addEventListener(type, lost);
    };
    const move = (event: TouchEvent) => {
      if (!from) return;
      // The app handles it itself, also when it only says so once the finger has moved a little.
      if (event.defaultPrevented) return finish(false);
      const across = event.touches[0]!.clientX - from.x;
      const down = event.touches[0]!.clientY - from.y;
      if (pulled === null) {
        // Its first move says what a touch is: a scroll, a swipe or something the app handles itself stays that.
        if (down <= Math.abs(across)) {
          from = null;
          return;
        }
        settling?.stop();
      }
      if (event.cancelable) event.preventDefault();
      pulled = Math.max(0, down);
      moved.toggleAttribute("data-armed", pulled >= PULL);
      show(rubberband(pulled, PULL_ROOM));
    };
    const end = () => finish(true);
    const cancel = () => finish(false);
    root.addEventListener("touchstart", start, { passive: true });
    root.addEventListener("touchmove", move, { passive: false });
    root.addEventListener("touchend", end);
    root.addEventListener("touchcancel", cancel);
    return () => {
      root.removeEventListener("touchstart", start);
      root.removeEventListener("touchmove", move);
      root.removeEventListener("touchend", end);
      root.removeEventListener("touchcancel", cancel);
      settling?.stop();
    };
  }, [on, page, symbol]);
}

/** What {@link ScreenPage} takes. @internal */
export interface ScreenPageProps {
  props: ComposedNode["props"];
  label: string | undefined;
  /** Sends the page's `refresh`, and settles once the app has answered or it was refused. */
  onRefresh: (origin: PressOrigin) => Promise<void>;
  buttonRef: (element: HTMLElement | null) => void;
  children: ReactNode;
}

/**
 * The screen's page: its bar, what it holds, and how it refreshes. The document scrolls it.
 * @internal
 */
export function ScreenPage({ props: p, label, onRefresh, buttonRef, children }: ScreenPageProps): JSX.Element {
  const title = p.title as string;
  const fill = p.fill as string | undefined;
  const refreshable = p.refreshable === true;
  const titleId = useId();
  const page = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLElement>(null);
  const symbol = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const moreContrast = useMediaQuery("(prefers-contrast: more)", false);
  const [asked, setAsked] = useState(false);
  const waiting = useRef(false);
  const busy = asked || p.refreshing === true;
  const refresh = async (origin: PressOrigin) => {
    // The ref, because a second press can come before the first one is drawn.
    if (busy || waiting.current) return;
    waiting.current = true;
    setAsked(true);
    await onRefresh(origin);
    waiting.current = false;
    setAsked(false);
  };
  const colors = fill === undefined ? undefined : fillColors(fill, moreContrast);
  useDocument(bar, { title, fill: colors?.fill, refreshable });
  usePull(page, symbol, { on: refreshable, busy, reduced, refresh: () => void refresh("pointer") });
  const barStyle: CSSProperties | undefined = colors && { backgroundColor: colors.fill, color: colors.words };
  return (
    <div ref={page} data-slot="ouro-screen-page" className="box-border min-h-dvh bg-background text-foreground">
      <div data-slot="ouro-screen-page-top" className="sticky top-0 isolate z-10">
        {refreshable && (
          <div ref={symbol} data-slot="ouro-screen-page-pull" aria-hidden="true" className="group pointer-events-none invisible absolute inset-x-0 bottom-0 flex justify-center">
            <div className="box-border flex size-ouro-9 items-center justify-center rounded-full border border-solid border-border bg-background text-muted-foreground shadow-(--shadow-sm) group-data-armed:text-primary">
              <RefreshSymbol />
            </div>
          </div>
        )}
        <header
          ref={bar}
          data-slot="ouro-screen-page-bar"
          data-ouro-allow="opaque-scroll-shelf"
          data-ouro-allow-why="The page's bar is solid, so its title reads at full contrast on the app's colour whatever scrolls under it."
          style={barStyle}
          className={cn(
            "relative box-border grid min-h-11 items-center border-0 border-b border-solid pt-[env(safe-area-inset-top,0px)]",
            // Transparent, so forced colours still part the bar from the page.
            colors ? "border-transparent" : "border-border bg-background text-foreground",
            refreshable
              ? "grid-cols-[calc(var(--spacing)*11)_minmax(0,1fr)_calc(var(--spacing)*11)] pl-[max(0.25rem,env(safe-area-inset-left,0px))] pr-[max(0.25rem,env(safe-area-inset-right,0px))]"
              : "grid-cols-[minmax(0,1fr)] pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))]",
          )}
        >
          <h1 id={titleId} data-slot="ouro-screen-page-title" aria-label={label} className={cn("m-0 py-2 text-center font-[family-name:var(--font-heading,inherit)] text-base font-semibold wrap-anywhere", refreshable && "col-start-2")}>{title}</h1>
          {refreshable && (
            <button
              ref={buttonRef}
              type="button"
              data-ouro-control="ouro-screen"
              data-ouro-part="refresh"
              aria-label={(p.refreshLabel ?? "Refresh") as string}
              aria-disabled={busy || undefined}
              aria-busy={busy || undefined}
              onClick={(event) => void refresh(pressOrigin(event))}
              className={cn(
                "press relative m-0 box-border inline-flex size-ouro-9 cursor-pointer touch-manipulation appearance-none items-center justify-center justify-self-center rounded-ouro-control border-2 border-solid border-transparent bg-transparent p-0 text-inherit [-webkit-tap-highlight-color:transparent]",
                // The page's scroll padding keeps rows clear of the bar. In the bar itself it would scroll the page on focus, so undo it.
                "[scroll-margin-block:calc(-1*var(--ouro-screen-bar-height,0px))_var(--ouro-screen-bar-height,0px)]",
                "outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid",
                "aria-disabled:cursor-progress motion-safe:not-aria-disabled:active:scale-(--ouro-press-scale)",
                // On the app's own colour a pointer changes no colour, so the words keep their contrast.
                colors ? "outline-current pointer-fine:not-aria-disabled:hover:border-current" : "outline-ring pointer-fine:not-aria-disabled:hover:bg-accent",
              )}
            >
              <TouchTarget />
              {busy ? <BusySymbol /> : <RefreshSymbol />}
            </button>
          )}
        </header>
      </div>
      <div role="status" data-slot="ouro-screen-page-status" className="sr-only">{busy && ((p.refreshingLabel ?? "Refreshing") as string)}</div>
      <main aria-labelledby={titleId} data-slot="ouro-screen-page-main" className={p.layout === "edge" ? edgeClass : insetClass}>
        <Stack data-ouro-screen-column="" gap={p.layout === "edge" ? "none" : "md"} className={columnClass}>{children}</Stack>
      </main>
    </div>
  );
}

interface Row { id: string; top: number }

const pageOf = (tree: ComposedNode | undefined) => tree?.component === "Screen.Page" ? tree : undefined;

/** What draws nothing itself, as an app part's slot, stands where the first thing in it does. */
function boxOf(element: Element): DOMRect {
  let drawn = element;
  while (!drawn.getClientRects().length && drawn.firstElementChild) drawn = drawn.firstElementChild;
  return drawn.getBoundingClientRect();
}

/** The page's rows from the top down. The column's elements stand in the tree's order, so they pair up by index; a nested column counts as its rows. */
function rowsIn(node: ComposedNode, column: Element): [string, Element][] {
  return node.children.flatMap((child, index): [string, Element][] => {
    const element = column.children[index]!;
    return child.component === "Stack" && child.props.direction !== "horizontal" ? rowsIn(child, element) : [[child.id, element]];
  });
}

const columnIn = (screen: Element) => screen.querySelector("[data-ouro-screen-column]")!;

/** Where the rows a person can see stand, before the screen changes; null at the very top, where new rows are to show. @internal */
export function readPlace(screen: Element, before: ComposedNode | undefined, after: ComposedNode | undefined): Row[] | null {
  const page = pageOf(before);
  if (!page || pageOf(after)?.id !== page.id || window.scrollY <= 0) return null;
  const under = screen.querySelector('[data-slot="ouro-screen-page-bar"]')!.getBoundingClientRect().bottom;
  return rowsIn(page, columnIn(screen)).flatMap(([id, element]) => {
    const { top, bottom } = boxOf(element);
    return bottom > under && top < window.innerHeight ? [{ id, top }] : [];
  });
}

/** Puts the first of those rows that is still there back where it stood. @internal */
export function keepPlace(screen: Element, tree: ComposedNode, place: Row[]): void {
  const rows = new Map(rowsIn(tree, columnIn(screen)));
  for (const { id, top } of place) {
    const box = rows.has(id) && boxOf(rows.get(id)!);
    // A part can be there and draw nothing, and then it stands nowhere.
    if (box && box.height > 0) return window.scrollBy({ top: box.top - top, behavior: "instant" });
  }
}
