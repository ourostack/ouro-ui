"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type JSX, type MouseEvent, type ReactNode, type RefObject } from "react";
import { Stack } from "@/registry/ouro/components/ouro/stack/stack";
<<<<<<< HEAD
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { ConfirmDialogSurface } from "@/registry/ouro/components/ouro/dialog/confirm-dialog";
import { DialogClose } from "@/registry/ouro/components/ouro/dialog/dialog-parts";
import { SheetFrame, type SheetSnapPoint } from "@/registry/ouro/components/ouro/sheet/sheet";
import { Toaster } from "@/registry/ouro/components/ouro/toast/toaster";
import { tabClass } from "@/registry/ouro/components/ouro/tab-bar/tab-bar-styles";
import { fillColors, type ComposedNode, type ScreenEventMessage } from "@/registry/ouro/lib/ouro/a2ui-core";
=======
import { fillColors, pageFooterPlace, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
>>>>>>> origin/main
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { lastPress } from "@/registry/ouro/lib/ouro/last-input";
import { pressOrigin, type PressOrigin } from "@/registry/ouro/lib/ouro/press-origin";
import { returnFocusTo } from "@/registry/ouro/lib/ouro/return-focus";
import { rubberband, spring, type SpringHandle } from "@/registry/ouro/lib/ouro/spring";
import { pageThemeColor } from "@/registry/ouro/lib/ouro/theme-color";
import { TouchTarget } from "@/registry/ouro/lib/ouro/touch-target";
import { toast, type ToastOptions } from "@/registry/ouro/lib/ouro/toast";
import { useMediaQuery } from "@/registry/ouro/lib/ouro/use-media-query";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";
import { visibleAnimation } from "@/registry/ouro/lib/ouro/visible-animation";

/** Stops are fixed for the lifetime of an opening; content height remains adaptive. */
const sheetStops: Record<string, SheetSnapPoint[] | undefined> = { partial: [0.7, 1], full: [1] };

/** A native sheet retained until its exit finishes. @internal */
export function ScreenSheet({ node, there, active, pendingClose, trigger, onClose, onGone, footer, children }: {
  node: ComposedNode;
  there: boolean;
  active: boolean;
  pendingClose: boolean;
  trigger: RefObject<HTMLElement | null>;
  onClose: () => Promise<void>;
  onGone: () => void;
  footer: ReactNode;
  children: ReactNode;
}): JSX.Element {
  const [away, setAway] = useState(false);
  const [down, setDown] = useState(false);
  const height = String(node.props.height ?? "content");
  const [opened, setOpened] = useState(height);
  const opener = useRef(trigger.current);
  const anchor = useRef<HTMLSpanElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (active) opener.current = trigger.current;
  }, [active, trigger]);
  const open = there && active && !away && !pendingClose;
  if (down && opened !== height) setOpened(height);
  if (down && open) setDown(false);
  useEffect(() => {
    if (down && !there) onGone();
  });
  return <><span ref={marker} hidden /><SheetFrame
    key={opened}
    title={(node.props["@label"] ?? node.props.title) as string}
    hideTitle={node.props.hideTitle === true}
    description={node.props.description as string | undefined}
    closeLabel={(node.props.closeLabel as string | undefined) ?? "Close"}
    side="bottom"
    snapPoints={sheetStops[opened]}
    open={open}
    finalFocus={() => {
      const current = marker.current?.closest('[data-ouro="ouro-screen"]')?.querySelector<HTMLElement>('[data-tab][aria-current="page"]');
      return returnFocusTo(opener.current?.isConnected && !opener.current.closest("[hidden], [inert]") ? opener.current : current ?? null, anchor.current?.closest<HTMLElement>('[role="dialog"]'));
    }}
    onOpenChange={(next) => {
      if (next || !open) return;
      setAway(true);
      void onClose().finally(() => setAway(false));
    }}
    onOpenChangeComplete={(next) => setDown(!next)}
    footer={footer}
  ><span ref={anchor} hidden />{children}</SheetFrame></>;
}

/** A tree-owned confirmation: only the app's next tree closes it. @internal */
export function ScreenConfirmDialog({ node, active, trigger, onEvent }: {
  node: ComposedNode;
  active: boolean;
  trigger?: RefObject<HTMLElement | null>;
  onEvent: (event: "confirm" | "close", origin?: PressOrigin) => Promise<void>;
}): JSX.Element {
  const cancel = useRef<HTMLButtonElement>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const running = useRef(false);
  const mounted = useRef(false);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const confirm = (event: MouseEvent<HTMLButtonElement>) => {
    if (!active || node.props.busy === true || running.current) return;
    running.current = true;
    setPending(true);
    void onEvent("confirm", pressOrigin(event)).finally(() => {
      running.current = false;
      if (mounted.current) setPending(false);
    });
  };
  const tone = node.props.tone === "destructive" ? "destructive" : "primary";
  return <><span ref={anchor} hidden /><ConfirmDialogSurface
    open={active}
    title={node.props.title as string}
    description={node.props.description as string | undefined}
    descriptionLive="polite"
    cancelRef={cancel}
    popupRef={popup}
    finalFocus={() => {
      const screen = anchor.current?.closest('[data-ouro="ouro-screen"]');
      const current = screen?.querySelector<HTMLElement>('[data-tab][aria-current="page"]');
      const first = [...screen?.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex="0"]') ?? []].find((element) => !element.closest("[hidden], [inert]"));
      const opener = trigger?.current;
      return returnFocusTo(active && opener?.isConnected && !opener.closest("[hidden], [inert]") ? opener : current ?? first ?? null, popup.current);
    }}
    onOpenChange={(open, details) => {
      if (open || !active) return;
      const origin = details.event instanceof KeyboardEvent ? "keyboard"
        : details.event instanceof globalThis.MouseEvent ? pressOrigin(details.event) : undefined;
      void onEvent("close", origin);
    }}
    data-ouro-control="ouro-screen"
    data-ouro-part="confirm-popup"
  >
    <DialogClose ref={cancel} render={<Button variant="outline" tone="secondary" data-ouro-control="ouro-screen" data-ouro-part="confirm-close">{(node.props.cancelLabel ?? "Cancel") as string}</Button>} />
    <Button tone={tone} loading={node.props.busy === true || pending} onClick={confirm} data-ouro-control="ouro-screen" data-ouro-part="confirm">{node.props.confirmLabel as string}</Button>
  </ConfirmDialogSurface></>;
}

const tabPaths: Record<string, string[]> = {
  home: ["m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z", "M9 21v-8h6v8"],
  search: ["M21 21l-4.34-4.34", "M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0"],
  chat: ["M16 3H4a2 2 0 0 0-2 2v12l4-4h10a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2Z", "M8 17v2a2 2 0 0 0 2 2h8l4 3V11a2 2 0 0 0-2-2"],
  people: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0", "M22 21v-2a4 4 0 0 0-3-3.87", "M16 3.13a4 4 0 0 1 0 7.75"],
  person: ["M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0", "M15 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0", "M6 20v-1a6 6 0 0 1 12 0v1"],
  settings: ["M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8", "M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1Z"],
  list: ["M8 6h13", "M8 12h13", "M8 18h13", "M3 6h.01", "M3 12h.01", "M3 18h.01"],
  calendar: ["M8 2v4", "M16 2v4", "M3 10h18", "M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"],
  heart: ["M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78Z"],
  bell: ["M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9", "M10 21h4"],
  target: ["M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0", "M13 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0"],
  add: ["M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0", "M12 8v8", "M8 12h8"],
  book: ["M12 7v14", "M3 3h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5v17h-5a4 4 0 0 0-4 1 4 4 0 0 0-4-1H3Z"],
  photo: ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z", "M10 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0", "m21 15-5-5L5 21"],
  map: ["m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3Z", "M9 3v15", "M15 6v15"],
  cart: ["M2 2h2l3 14h12l3-10H5", "M9 21a1 1 0 1 1-2 0 1 1 0 0 1 2 0", "M20 21a1 1 0 1 1-2 0 1 1 0 0 1 2 0"],
};

/** The decorative symbol named by core's screen contract. @internal */
export function ScreenTabIcon({ name }: { name: string }): JSX.Element {
  return <svg data-slot="ouro-screen-tab-icon" data-icon={name} aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-ouro-6 shrink-0">
    {tabPaths[name]!.map((path, index) => <path key={index} d={path} />)}
  </svg>;
}

/** One of the screen's main destinations, using its word as its name. @internal */
export function ScreenTab({ node, current, onSelect }: { node: ComposedNode; current: boolean; onSelect: (event: MouseEvent) => void }): JSX.Element {
  return <button type="button" data-slot="ouro-screen-tab" data-ouro-control="ouro-screen" data-ouro-part="tab" data-tab={node.id} aria-current={current ? "page" : undefined} onClick={onSelect} className={cn(tabClass, "min-h-14 cursor-pointer border-0 bg-transparent py-1 font-[inherit] pointer-coarse:min-h-ouro-11 md:rounded-ouro-inner")}>
    <TouchTarget />
    <ScreenTabIcon name={(node.props.icon ?? "list") as string} />
    <span data-slot="ouro-screen-tab-label" className="max-w-full text-center text-xs leading-tight font-semibold wrap-anywhere">{node.props.label as string}</span>
  </button>;
}

/** How far a finger pulls, in px, before letting go refreshes. */
const PULL = 96;
/** The room the symbol has to follow a pull: it is just clear of the bar when letting go refreshes. */
const PULL_ROOM = 200;

/** From how many px of the window covered it is a keyboard that covers them: a browser's own toolbars cover some of it too. */
const KEYBOARD = 150;

const columnClass = "min-w-0 [:where(&>[data-slot=badge],&>[data-slot=button])]:w-fit";
const insetClass =
  "pt-4 " +
  "pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))]";
// A row fills the width, so it is the row's words that keep clear of the window's edge, and everything's that clear a notch.
// On every column of the page, not on those inside a card, a row or an app's own part.
const edgeClass =
  "[&_[data-slot=stack]:not(:is([data-slot=card],[data-slot=item],[data-slot=ouro-screen-slot])_*)>[data-slot=item]]:pl-[max(1rem,env(safe-area-inset-left,0px))] " +
  "[&_[data-slot=stack]:not(:is([data-slot=card],[data-slot=item],[data-slot=ouro-screen-slot])_*)>[data-slot=item]]:pr-[max(1rem,env(safe-area-inset-right,0px))] " +
  "[&_[data-slot=stack]:not(:is([data-slot=card],[data-slot=item],[data-slot=ouro-screen-slot])_*)>:not([data-slot=stack],[data-slot=item],[data-slot=separator],[data-slot=aspect-ratio],[data-slot=ouro-screen-slot])]:ml-[env(safe-area-inset-left,0px)] " +
  "[&_[data-slot=stack]:not(:is([data-slot=card],[data-slot=item],[data-slot=ouro-screen-slot])_*)>:not([data-slot=stack],[data-slot=item],[data-slot=separator],[data-slot=aspect-ratio],[data-slot=ouro-screen-slot])]:mr-[env(safe-area-inset-right,0px)]";
// The last thing a page holds clears the home bar, unless a footer comes after it, which does so itself.
const insetEndClass = "pb-[max(1rem,env(safe-area-inset-bottom,0px))]";
const edgeEndClass = "pb-[env(safe-area-inset-bottom,0px)]";
const footerClass =
  // The home bar's space goes while a keyboard covers it.
  "sticky bottom-(--ouro-screen-keyboard,0px) isolate z-10 mt-auto box-border bg-background text-center wrap-anywhere pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] data-keyboard:pb-2 data-scrolls:static " +
  "pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] " +
  // Drawn over the footer's top edge, so that the footer is as tall with the line as without it.
  "data-parted:before:absolute data-parted:before:inset-x-0 data-parted:before:top-0 data-parted:before:border-0 data-parted:before:border-t data-parted:before:border-solid data-parted:before:border-border data-parted:before:content-['']";
const footerColumnClass =
  "mx-auto max-w-[560px] " +
  // A label too long for its line wraps, and the button grows.
  "[&>[data-slot=button]]:h-auto [&>[data-slot=button]]:min-h-[max(var(--ouro-button-h),var(--ouro-size-6))] [&>[data-slot=button]]:py-1 [&>[data-slot=button]]:whitespace-normal " +
  // The page's scroll padding keeps what it holds clear of the footer. In the footer itself it would scroll the page on focus, so undo it.
  "[&>[data-slot=button]]:[scroll-margin-block:var(--ouro-screen-footer-room,0px)_calc(-1*var(--ouro-screen-footer-room,0px))]";

function RefreshSymbol(): JSX.Element {
  return (
    <svg data-slot="ouro-screen-page-refresh-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-ouro-5">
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
  let before: string;
  return (value) => {
    if (holding.length === 0) before = read();
    const own = { value };
    holding.push(own);
    write(value);
    // Read back, as the document can keep it in another form.
    const kept = read();
    return () => {
      holding.splice(holding.indexOf(own), 1);
      if (read() === kept) write(holding.at(-1)?.value ?? before);
    };
  };
}

const rootStyle = (name: string) => holder(() => document.documentElement.style.getPropertyValue(name), (value) => document.documentElement.style.setProperty(name, value));
const holdTitle = holder(() => document.title, (title) => { document.title = title; });
const holdOverscroll = rootStyle("overscroll-behavior-y");
const holdScrollPadding = rootStyle("scroll-padding-top");
const holdScrollPaddingEnd = rootStyle("scroll-padding-bottom");

/** The window's title, its colour, and the room the bar takes at the top of what scrolls. */
<<<<<<< HEAD
function useDocument(bar: RefObject<HTMLElement | null>, { title, fill, refreshable, active }: { title: string; fill: string | undefined; refreshable: boolean; active: boolean }): void {
  useEffect(() => active ? holdTitle(title) : undefined, [title, active]);
  useEffect(() => active ? pageThemeColor(bar.current!, fill) : undefined, [bar, fill, active]);
=======
function useDocument(bar: RefObject<HTMLElement | null>, { title, fill, refreshable, bare }: { title: string; fill: string | undefined; refreshable: boolean; bare: boolean }): void {
  useEffect(() => holdTitle(title), [title]);
  useEffect(() => pageThemeColor(bar.current!, fill), [bar, fill, bare]);
>>>>>>> origin/main
  // A pull is the page's own, so the browser's pull to reload is off.
  useEffect(() => active && refreshable ? holdOverscroll("contain") : undefined, [refreshable, active]);
  useEffect(() => {
    if (!active) return;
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
  },
<<<<<<< HEAD
  // Stryker disable next-line ArrayDeclaration: the ref stays the same for good.
  [bar, active]);
=======
  // With and without a bar it is another element.
  [bar, bare]);
}

/** How much of the window an on-screen keyboard covers, in px. A zoom shows less of the page too, and covers nothing. */
function keyboardHeight(): number {
  const { height, scale } = window.visualViewport!;
  const covered = window.innerHeight - height * scale;
  return covered > KEYBOARD ? covered : 0;
}

/**
 * Keeps the page's footer where core says: at the bottom of what the keyboard leaves of the window, or after the rest of the
 * page. Only its styles change, so its buttons stay the same ones, with the focus or the press they have.
 */
function useFooter(page: RefObject<HTMLElement | null>, bar: RefObject<HTMLElement | null>, footer: RefObject<HTMLElement | null>, { on, bare }: { on: boolean; bare: boolean }): void {
  useLayoutEffect(() => {
    if (!on) return;
    const whole = page.current!;
    const top = bar.current!;
    const element = footer.current!;
    const rest = element.previousElementSibling as HTMLElement;
    let keyboard = 0;
    let lift = 0;
    let placed: string | undefined;
    let release: (() => void) | undefined;
    let tall = window.innerHeight;
    // What has focus, if a person can see it. Somebody who has scrolled away from it isn't taken back to it.
    let seen: Element | null = null;
    const look = () => {
      const focused = document.activeElement!;
      const box = focused.getBoundingClientRect();
      // What the footer hides counts as seen, so that it comes clear when the footer moves.
      seen = whole.contains(focused) && box.bottom > top.getBoundingClientRect().bottom && box.top < window.innerHeight - lift ? focused : null;
    };
    const follow = () => {
      const { offsetTop, height } = window.visualViewport!;
      const stays = !element.hasAttribute("data-scrolls");
      // While a keyboard is up the browser can also move what shows of the window down over the rest of it.
      lift = Math.min(keyboard, Math.max(0, window.innerHeight - offsetTop - height));
      element.style.setProperty("--ouro-screen-keyboard", `${lift}px`);
      element.style.setProperty("--ouro-screen-footer-room", `${stays ? element.offsetHeight + keyboard - lift : 0}px`);
      element.toggleAttribute("data-parted", stays && Math.round(rest.getBoundingClientRect().bottom - element.getBoundingClientRect().top) > 0);
    };
    const place = () => {
      keyboard = keyboardHeight();
      // Before it is measured: without the home bar's space it is less tall.
      element.toggleAttribute("data-keyboard", keyboard > 0);
      const room = { height: window.innerHeight, keyboard, top: top.offsetHeight, content: rest.offsetHeight, footer: element.offsetHeight };
      const { stays } = pageFooterPlace(room);
      element.toggleAttribute("data-scrolls", !stays);
      // One that comes after the rest is at the bottom of what the keyboard leaves when everything fits there.
      whole.style.minHeight = stays ? "" : `calc(100dvh - ${keyboard}px)`;
      release?.();
      release = holdScrollPaddingEnd(`${keyboard + (stays ? room.footer : 0)}px`);
      follow();
      // What the page holds can change without moving the footer, and then the page stays where it is.
      // Nor does it move when a browser's own toolbars come and go, as they do while a person scrolls: that changes the home bar's space too.
      const now = JSON.stringify([keyboard, room.top, (element.firstElementChild as HTMLElement).offsetHeight, stays]);
      const resized = Math.abs(room.height - tall) > KEYBOARD;
      if (now === placed && !resized) return;
      const focused = document.activeElement!;
      if (focused === seen) focused.scrollIntoView({ block: "nearest", behavior: "instant" });
      placed = now;
      tall = room.height;
    };
    const scrolled = () => {
      follow();
      look();
    };
    look();
    const sized = new ResizeObserver(place);
    for (const part of [top, rest, element]) sized.observe(part);
    const viewport = window.visualViewport!;
    const heard: [EventTarget, string, () => void][] = [[window, "resize", place], [viewport, "resize", place], [window, "scroll", scrolled], [viewport, "scroll", scrolled], [whole, "focusin", look]];
    // Stryker disable next-line ObjectLiteral,BooleanLiteral: it only tells the browser that the listener never stops a scroll.
    for (const [target, type, listener] of heard) target.addEventListener(type, listener, { passive: true });
    return () => {
      sized.disconnect();
      for (const [target, type, listener] of heard) target.removeEventListener(type, listener);
      whole.style.minHeight = "";
      release?.();
    };
  }, [on, bare, page, bar, footer]);
>>>>>>> origin/main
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
  // Stryker disable next-line ObjectLiteral: the layout effect below sets it before a touch can read it.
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
    const end = ({ type }: Event) => finish(type === "touchend");
    const start = ({ touches, target }: TouchEvent) => {
      finish(false);
      // Zoomed in, a finger moves what the window shows of the page, also at its top.
      if (touches.length > 1 || live.current.busy || window.scrollY > 0 || window.visualViewport!.scale > 1 || takesTouch(target as Element, root)) return;
      from = { x: touches[0]!.clientX, y: touches[0]!.clientY };
      // A touch ends on what it started on, and doesn't reach the page once an update has removed that.
      for (const type of ["touchend", "touchcancel"]) target!.addEventListener(type, end);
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
    // Stryker disable next-line BooleanLiteral: it only tells the browser that the listener never stops a scroll.
    root.addEventListener("touchstart", start, { passive: true });
    root.addEventListener("touchmove", move, { passive: false });
    return () => {
      root.removeEventListener("touchstart", start);
      root.removeEventListener("touchmove", move);
      pulled = null;
      settling?.stop();
    };
  }, [on, page, symbol]);
}

/** WebKit leaves something that takes focus behind the bar or the footer there, as the window shows that place. */
function comeClear({ target }: FocusEvent): void {
  // What is pressed stays under the finger, and what takes focus out of sight is left there.
  if (!["", "keyboard"].includes(lastPress())) return;
  const { top, bottom } = (target as Element).getBoundingClientRect();
  if (bottom > 0 && top < window.innerHeight) (target as Element).scrollIntoView({ block: "nearest", behavior: "instant" });
}

/** What {@link ScreenPage} takes. @internal */
export interface ScreenPageProps {
  active?: boolean | undefined;
  contained?: boolean | undefined;
  main?: boolean | undefined;
  props: ComposedNode["props"];
  label: string | undefined;
  /** Sends the page's `refresh`, and settles once the app has answered or it was refused. */
  onRefresh: (origin: PressOrigin) => Promise<void>;
  buttonRef: (element: HTMLElement | null) => void;
  /** What stays at the bottom, if it has any. */
  footer: ReactNode;
  children: ReactNode;
}

/**
 * The screen's page: its bar, what it holds, its footer, and how it refreshes. The document scrolls it.
 * @internal
 */
<<<<<<< HEAD
export function ScreenPage({ props: p, label, onRefresh, buttonRef, children, active = true, contained = false, main = true }: ScreenPageProps): JSX.Element {
=======
export function ScreenPage({ props: p, label, onRefresh, buttonRef, footer, children }: ScreenPageProps): JSX.Element {
>>>>>>> origin/main
  const title = p.title as string;
  const fill = p.fill as string | undefined;
  const refreshable = p.refreshable === true;
  const bare = p.hideTitle === true;
  const edge = p.layout === "edge";
  const titleId = useId();
  const page = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLElement>(null);
  const symbol = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  // Stryker disable next-line BooleanLiteral: the server's guess lasts only until hydration.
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
<<<<<<< HEAD
  useDocument(bar, { title, fill: colors?.fill, refreshable, active: active && main });
  usePull(page, symbol, { on: active && refreshable, busy, reduced, refresh: () => void refresh("pointer") });
=======
  useDocument(bar, { title, fill: colors?.fill, refreshable, bare });
  useFooter(page, bar, foot, { on: Boolean(footer), bare });
  // Not React's own: an app's part is drawn by a root of its own, whose focus doesn't reach the page's handlers. It goes with the element.
  // Stryker disable next-line ArrayDeclaration: the ref is the same object for the page's life, so any constant list runs this effect once.
  useEffect(() => page.current!.addEventListener("focusin", comeClear), [page]);
  usePull(page, symbol, { on: refreshable, busy, reduced, refresh: () => void refresh("pointer") });
>>>>>>> origin/main
  const barStyle: CSSProperties | undefined = colors && { backgroundColor: colors.fill, color: colors.words };
  const Content = contained ? "div" : "main";
  return (
<<<<<<< HEAD
    <div ref={page} data-slot="ouro-screen-page" role={contained ? main ? "main" : "region" : undefined} aria-labelledby={contained ? titleId : undefined} className={cn("box-border bg-background text-foreground", contained ? "min-h-full" : "min-h-dvh")}>
=======
    <div ref={page} data-slot="ouro-screen-page" className="box-border flex min-h-dvh flex-col bg-background text-foreground">
>>>>>>> origin/main
      <div data-slot="ouro-screen-page-top" className="sticky top-0 isolate z-10">
        {refreshable && (
          <div ref={symbol} data-slot="ouro-screen-page-pull" aria-hidden="true" className="group pointer-events-none invisible absolute inset-x-0 bottom-0 flex justify-center">
            <div data-slot="ouro-screen-page-pull-badge" className="box-border flex size-ouro-9 items-center justify-center rounded-full border border-solid border-border bg-background text-muted-foreground shadow-(--shadow-sm) group-data-armed:text-primary">
              <RefreshSymbol />
            </div>
          </div>
        )}
<<<<<<< HEAD
        <header
          ref={bar}
          role={contained ? "group" : undefined}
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
              data-slot="ouro-screen-page-refresh"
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
      <Content aria-labelledby={contained ? undefined : titleId} data-slot="ouro-screen-page-main" className={p.layout === "edge" ? edgeClass : insetClass}>
        <Stack data-ouro-screen-column="" gap={p.layout === "edge" ? "none" : "md"} className={columnClass}>{children}</Stack>
      </Content>
=======
        {bare ? (
          // The page's own colour behind the clock, so nothing that scrolls shows through there.
          <div ref={bar as RefObject<HTMLDivElement | null>} data-slot="ouro-screen-page-clock" aria-hidden="true" className="h-[env(safe-area-inset-top,0px)] bg-background" />
        ) : (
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
                data-slot="ouro-screen-page-refresh"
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
        )}
      </div>
      <div role="status" data-slot="ouro-screen-page-status" className="sr-only">{busy && ((p.refreshingLabel ?? "Refreshing") as string)}</div>
      <main data-slot="ouro-screen-page-main" {...(bare ? { "aria-label": label ?? title } : { "aria-labelledby": titleId })} className="flex grow flex-col">
        <div data-slot="ouro-screen-page-content" className={cn(edge ? edgeClass : insetClass, footer ? !edge && "pb-4" : edge ? edgeEndClass : insetEndClass)}>
          <Stack data-ouro-screen-column="" gap={edge ? "none" : "md"} className={columnClass}>{children}</Stack>
        </div>
        {footer && <div ref={foot} data-slot="ouro-screen-page-footer" data-ouro-allow="opaque-scroll-shelf" data-ouro-allow-why="The footer is solid, so its words read at full contrast whatever scrolls under it."
          className={footerClass}><Stack gap="sm" className={footerColumnClass}>{footer}</Stack></div>}
      </main>
>>>>>>> origin/main
    </div>
  );
}

/**
 * A showing, or its tombstone until the newest tree omits or changes it.
 * @claim "A showing, or its tombstone until the newest tree omits or changes it." registry/ouro/components/ouro/ouro-screen/ouro-screen.toast.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.toast.test.tsx::ScreenToasts lifetime > removes an omitted node silently and treats its return as a new showing) verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.toast.test.tsx::ScreenToasts lifetime > keeps an action toast, sends action only, and never resurrects the unchanged node)
 */
interface ScreenToastShowing {
  signature: string;
  toastId: string;
  showing: boolean;
}

/**
 * JSON objects have no meaningful key order; a copied tree is not a new showing.
 * @claim "JSON objects have no meaningful key order; a copied tree is not a new showing." registry/ouro/components/ouro/ouro-screen/ouro-screen.toast.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.toast.test.tsx::ScreenToasts lifetime > does not restart for reordered prop keys and uses the newest callback)
 */
function toastSignature(node: ComposedNode): string {
  return JSON.stringify(node, (_key, value: unknown) => {
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
    }
    return value;
  });
}

/**
 * Joins the newest whole screen tree to the window's native toast queue. Mount once outside tab Activities.
 * @claim "Joins the newest whole screen tree to the window's native toast queue." test/ouro-screen-toast.cases.test.tsx verify:testExists(test/ouro-screen-toast.cases.test.tsx::OuroScreen Toast core replay > omits a toast with a cached tab page and starts a fresh showing when it returns)
 * @internal
 */
export function ScreenToasts({ tree, emit }: { tree: ComposedNode; emit: (message: ScreenEventMessage) => void }): JSX.Element | null {
  const scope = useId();
  const [needed, setNeeded] = useState(false);
  const hasToast = (node: ComposedNode): boolean => node.component === "Screen.Toast" || node.children.some(hasToast);
  const present = hasToast(tree);
  if (present && !needed) setNeeded(true);
  const entries = useRef(new Map<string, ScreenToastShowing>());
  const currentEmit = useRef(emit);
  useLayoutEffect(() => { currentEmit.current = emit; }, [emit]);
  useEffect(() => {
    const nodes = new Map<string, ComposedNode>();
    const visit = (node: ComposedNode) => {
      if (node.component === "Screen.Toast") nodes.set(node.id, node);
      node.children.forEach(visit);
    };
    visit(tree);
    for (const [id, showing] of entries.current) {
      if (nodes.has(id)) continue;
      entries.current.delete(id);
      showing.showing = false;
      toast.dismiss(showing.toastId);
    }
    for (const [id, node] of nodes) {
      const signature = toastSignature(node);
      if (entries.current.get(id)?.signature === signature) continue;
      const showing: ScreenToastShowing = { signature, toastId: `${scope}-screen-toast-${id}`, showing: true };
      entries.current.set(id, showing);
      const finish = (event: "action" | "close") => {
        if (entries.current.get(id) !== showing || !showing.showing) return;
        showing.showing = false;
        if (event === "action") toast.dismiss(showing.toastId);
        currentEmit.current({ id, event });
      };
      toast(node.props.message as string, {
        id: showing.toastId,
        description: node.props.description as string | undefined,
        tone: node.props.tone as ToastOptions["tone"],
        closeLabel: node.props.closeLabel as string | undefined,
        action: node.props.actionLabel === undefined ? undefined : { label: node.props.actionLabel as string, onClick: () => finish("action") },
        onClose: () => finish("close"),
      });
    }
  }, [tree, scope]);
  useEffect(() => () => {
    for (const showing of entries.current.values()) {
      showing.showing = false;
      toast.dismiss(showing.toastId);
    }
    entries.current.clear();
  }, []);
  return needed || present ? <Toaster avoid={'[role="alertdialog"]:not([data-ouro="toast"]), [data-slot="ouro-screen-page-footer"]'} /> : null;
}
