"use client";

import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type JSX, type KeyboardEvent, type MouseEvent, type ReactNode, type PointerEvent as ReactPointerEvent, type RefObject, type SVGProps } from "react";
import { createPortal, flushSync } from "react-dom";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Kbd } from "@/registry/ouro/components/ouro/kbd/kbd";
import type { MenuAnchor, MenuEntry } from "@/registry/ouro/components/ouro/menu/menu";
import type { MessageAction } from "@/registry/ouro/components/ouro/message/message";
import { Tooltip } from "@/registry/ouro/components/ouro/tooltip/tooltip";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { ariaKeyShortcuts } from "@/registry/ouro/lib/ouro/key-shortcuts";
import { lazyImport } from "@/registry/ouro/lib/ouro/lazy-import";
import { useRowHover, type RowLayer, type RowMenuAt } from "@/registry/ouro/lib/ouro/row-hover";
import { usePlatform } from "@/registry/ouro/lib/ouro/use-platform";
import { rubberband, spring, type SpringHandle } from "@/registry/ouro/lib/ouro/spring";
import { useDrag } from "@/registry/ouro/lib/ouro/use-drag";

// The action bar: a small raised pill above the bubble's top corner (over a post's top end)
// or beside the bubble's top end, shown on hover (a mouse's only), while focus is in the message,
// after a tap, and while its menu is open; keyboard focus shows it at once. A mouse over the
// hidden bar is over the message, which shows it; on a touch screen the hidden bar lets taps
// through, so a tap on the message above never lands on it.
const barClass =
  "z-10 flex items-center gap-1 rounded-ouro-lg bg-popover p-0.5 text-popover-foreground ring-1 ring-border/60 shadow-(--shadow-lg) forced-colors:border forced-colors:border-solid " +
  "opacity-0 transition-opacity duration-(--ouro-duration-fast) ease-[ease] " +
  "pointer-fine:group-hover/message:opacity-100 group-focus-within/message:opacity-100 group-focus-within/message:transition-none " +
  "group-data-ouro-message-active/message:opacity-100 data-menu-open:opacity-100 " +
  "pointer-coarse:pointer-events-none pointer-coarse:group-focus-within/message:pointer-events-auto " +
  "pointer-coarse:group-data-ouro-message-active/message:pointer-events-auto pointer-coarse:data-menu-open:pointer-events-auto";


/** The bar's buttons that can take focus, in order: those an app's styles hide with `display: none` leave the order. */
const buttons = (bar: HTMLElement) =>
  [...bar.querySelectorAll<HTMLElement>("[data-ouro-message-action]:not(:disabled)")].filter((button) => getComputedStyle(button).display !== "none");

// The menu button's key in the bar's roving focus, apart from the actions' keys by its leading space.
// Stryker disable next-line StringLiteral: any key no action uses works the same.
const MENU_KEY = " menu";

type MenuModule = typeof import("@/registry/ouro/components/ouro/menu/menu-lazy");

// Menu's code, loaded once, as the first bar with a menu mounts, so a press opens the menu at once.
let menuLoaded: MenuModule | undefined;
const loadMenu = lazyImport(() => import("@/registry/ouro/components/ouro/menu/menu-lazy"), (module) => (menuLoaded = module));

/**
 * What a message in a `MessageList` gives the list's one action bar and menu, in place of drawing its own.
 *
 * @internal
 */
export interface MessageBarData {
  actions: readonly MessageAction[];
  menu: readonly MenuEntry[] | undefined;
  reactions: readonly MessageAction[] | undefined;
  /** The toolbar's name. */
  label: string;
  /** The menu button's name. */
  menuLabel: string;
  /** The menu's own name, for the menu the list opens. */
  menuName: string;
  /** The name of the row of reactions at the top of the menu. */
  reactionsLabel: string;
  start: boolean;
  post: boolean;
  beside: string | undefined;
  /** Where in the message the bar goes. */
  slot: () => HTMLElement | null;
}

/** The reactions at the top of a message's menu, as a row of menu items named by their labels, then the rest of its entries. */
function MessageMenuItems({ M, reactions, entries, label }: { M: MenuModule; reactions: readonly MessageAction[] | undefined; entries: readonly MenuEntry[] | undefined; label: string }): JSX.Element {
  const shown = reactions ?? [];
  // Left and right move along the row, as they would along a toolbar; up and down are the menu's, through every item.
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')];
    const at = items.indexOf(event.target as HTMLElement);
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[event.key];
    if (step === undefined || at < 0) return;
    event.preventDefault();
    event.stopPropagation();
    items[(at + step + items.length) % items.length]!.focus();
  };
  return (
    <>
      {shown.length > 0 && (
        <div
          data-slot="message-menu-reactions"
          role="group"
          aria-label={label}
          data-ouro-message-menu-reactions=""
          onKeyDown={keyDown}
          // Each reaction's shortcut sits under its emoji, small, so the row keeps its width; the emoji share one line.
          className="flex items-center gap-0.5 pb-1 [&>[role=menuitem]]:flex-1 [&>[role=menuitem]]:flex-col [&>[role=menuitem]]:gap-0.5 [&>[role=menuitem]]:px-1.5 [&>[role=menuitem]>kbd]:ms-0 [&>[role=menuitem]>kbd]:text-[0.625rem] [&>[role=menuitem]>kbd]:text-foreground"
        >
          {shown.map((reaction) => (
            <M.MenuItem key={reaction.key} onClick={reaction.onClick} disabled={reaction.disabled} shortcut={reaction.shortcut}>
              <span data-slot="message-menu-reaction" aria-hidden="true" data-ouro-message-menu-reaction={reaction.key} className="inline-flex size-ouro-5 items-center justify-center text-lg leading-none [&>svg]:size-ouro-5">
                {reaction.icon}
              </span>
              <span data-slot="message-menu-reaction-label" className="sr-only">{reaction.label}</span>
            </M.MenuItem>
          ))}
        </div>
      )}
      {shown.length > 0 && entries !== undefined && entries.length > 0 && <M.MenuSeparator />}
      <M.MenuEntries entries={entries ?? []} />
    </>
  );
}

/**
 * One action button of the bar. It is drawn again only when what it shows changes, not each time the bar is
 * ([test](registry/ouro/components/ouro/message/message.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message.test.tsx::Message actions > draws an action's button again only when it changes, and a click reaches the action's latest handler)")):
 * a click goes through `handlers`, which holds the committed handlers
 * ([test](registry/ouro/components/ouro/message/message.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message.test.tsx::Message actions > a click reaches the displayed action while an update suspends, and the new handler once it commits)")).
 */
const ActionButton = memo(function ActionButton({
  actionKey,
  label,
  shortcut,
  icon,
  disabled,
  tabStop,
  platform,
  handlers,
}: {
  actionKey: string;
  label: string;
  shortcut: readonly string[] | undefined;
  icon: ReactNode;
  disabled: boolean | undefined;
  tabStop: boolean;
  platform: ReturnType<typeof usePlatform>;
  handlers: RefObject<Map<string, (event: MouseEvent<HTMLButtonElement>) => void>>;
}): JSX.Element {
  const click = (event: MouseEvent<HTMLButtonElement>) => handlers.current.get(actionKey)!(event);
  return (
    <Tooltip
      content={
        shortcut === undefined ? (
          label
        ) : (
          <span data-slot="message-action-tooltip" className="inline-flex items-center gap-1.5">
            {label}
            <Kbd keys={shortcut} aria-hidden="true" />
          </span>
        )
      }
    >
      <Button
        data-ouro-control="message"
        data-ouro-part="action"
        data-ouro-message-action={actionKey}
        tone="secondary"
        variant="plain"
        size="sm"
        aria-label={label}
        aria-keyshortcuts={shortcut === undefined ? undefined : ariaKeyShortcuts(shortcut, platform)}
        disabled={disabled}
        tabIndex={tabStop ? 0 : -1}
        onClick={click}
        className="w-(--ouro-button-h) px-0"
      >
        <span data-slot="message-action-icon" aria-hidden="true" className="inline-flex size-ouro-4 items-center justify-center text-base leading-none [&>svg]:size-ouro-4">
          {icon}
        </span>
      </Button>
    </Tooltip>
  );
});

/**
 * The action bar of `Message`: a toolbar of icon buttons with tooltips, and the menu button
 * last. One Tab stop: the arrow keys, Home and End move between its buttons. Message loads this
 * file only for a message with actions or a menu.
 *
 * @internal
 */
export function MessageActionBar({
  actions,
  menu,
  reactions,
  // Stryker disable next-line StringLiteral: Message always passes its own label, and the list's bar opens the list's menu, which takes the label from the message's data.
  reactionsLabel = "Reactions",
  label,
  menuLabel,
  start,
  post,
  beside,
  onMenu,
  row,
  ending,
}: {
  actions: readonly MessageAction[];
  menu: readonly MenuEntry[] | undefined;
  /** The reactions at the top of the menu. */
  reactions?: readonly MessageAction[] | undefined;
  reactionsLabel?: string | undefined;
  label: string;
  menuLabel: string;
  start: boolean;
  /** Over a post's top end, a little lower than over a bubble, since a post's name line is its top. */
  post: boolean;
  /**
   * Beside the bubble rather than over its corner: the space from the bubble's end to the
   * message's (`start`: from the message's start to the bubble's), less `beside`, the room the
   * avatar's column takes before the bubble. Undefined puts the bar over the corner.
   */
  beside?: string | undefined;
  /**
   * The bar is a MessageList's shared bar, on the message it is over: shown while it is there, and its
   * menu button opens the list's shared menu, from this button.
   */
  onMenu?: ((button: HTMLElement) => void) | undefined;
  /** The message a shared bar is on; the Tab stop the bar remembers belongs to that message. */
  row?: Element | undefined;
  /** The shared bar is fading out after the pointer left its message. */
  ending?: boolean | undefined;
}): JSX.Element {
  const platform = usePlatform();
  const [menuOpen, setMenuOpen] = useState(false);
  // Menu, once this bar's menu button has been pressed: until then the button stands alone.
  const [M, setM] = useState<MenuModule | undefined>(undefined);
  const openMenu = () =>
    void loadMenu((Loaded) => {
      setM(() => Loaded);
      setMenuOpen(true);
    });
  const layered = onMenu !== undefined;
  const hasMenu = (menu !== undefined && menu.length > 0) || (reactions !== undefined && reactions.length > 0);
  // Fetched now, not on the first press, so nobody waits for the menu's code; it stays off the first
  // paint. After every render, so a bar that gains a menu fetches it too; loadMenu fetches once.
  useEffect(() => {
    if (hasMenu) void loadMenu();
  });
  // The handlers of the displayed actions, replaced on commit, so a render that suspends or is abandoned never
  // leaves a visible button calling a handler that did not commit, and a removed action leaves nothing behind.
  const handlers = useRef(new Map<string, (event: MouseEvent<HTMLButtonElement>) => void>());
  useLayoutEffect(() => {
    handlers.current = new Map(actions.map((action) => [action.key, action.onClick]));
  });
  const keys = actions.filter((action) => !action.disabled).map((action) => action.key);
  if (hasMenu) keys.push(MENU_KEY);
  const [current, setCurrent] = useState<{ row: Element | undefined; key: string } | undefined>(undefined);
  const tabStop = keys.find((key) => current !== undefined && current.row === row && key === current.key) ?? keys[0];
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const list = buttons(event.currentTarget);
    const at = list.indexOf(event.target as HTMLElement);
    if (at < 0) return;
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[event.key];
    const next = event.key === "Home" ? 0 : event.key === "End" ? list.length - 1 : step === undefined ? undefined : (at + step + list.length) % list.length;
    if (next === undefined) return;
    event.preventDefault();
    list[next]!.focus();
  };
  // One observer at a time, on the bar and each of its buttons: a button's size drops to nothing when an app
  // hides it and returns when it is shown, so the Tab stop moves to the first shown button if its own is hidden.
  // A new observer after the buttons, the menu's trigger, the row or the stop change reports once, with no layout read in a render.
  const barRef = useRef<HTMLDivElement>(null);
  const stopRef = useRef<{ tabStop: string | undefined; row: Element | undefined }>(undefined);
  useLayoutEffect(() => {
    stopRef.current = { tabStop, row };
  });
  const watched = JSON.stringify(keys);
  useEffect(() => {
    const bar = barRef.current!;
    const observer = new ResizeObserver(() => {
      const shown = buttons(bar).map((button) => button.getAttribute("data-ouro-message-action")!);
      const { tabStop: stop, row: at } = stopRef.current!;
      if (shown.length > 0 && !shown.some((key) => key === stop)) setCurrent({ row: at, key: shown[0]! });
    });
    observer.observe(bar);
    for (const button of bar.querySelectorAll("[data-ouro-message-action]:not(:disabled)")) observer.observe(button);
    return () => observer.disconnect();
  }, [watched, M, row, tabStop]);
  const focus = (event: FocusEvent<HTMLDivElement>) => {
    const key = (event.target as HTMLElement).getAttribute("data-ouro-message-action");
    // Stryker disable next-line ConditionalExpression: only the bar's buttons take focus, and a key of null falls back to the first button anyway.
    if (key !== null) setCurrent({ row, key });
  };
  const iconButton = "w-(--ouro-button-h) px-0";
  const more = <MoreIcon data-slot="message-more-icon" aria-hidden="true" className="size-ouro-4" />;
  const bar = (
    <div
      data-slot="message-actions"
      ref={barRef}
      role="toolbar"
      aria-label={label}
      data-ouro-message-actions=""
      data-ouro-row-layer={layered && beside === undefined ? "" : undefined}
      data-ouro-part="bar"
      data-menu-open={menuOpen ? "" : undefined}
      // Stryker disable next-line StringLiteral: the stylesheet reads the attribute's presence, never its value.
      data-ending-style={ending ? "" : undefined}
      onKeyDown={keyDown}
      onFocus={focus}
      // The chat bar's rise leaves a fixed 2px of extra clearance above the run gap: at a scaled root font the two
      // otherwise land a sub-pixel under the minimum gap from the message above, since both scale by the same ratio.
      className={cn(layered ? layerClass : barClass, beside === undefined ? ["absolute", start ? "start-2" : "end-2", post ? "-top-5" : "-top-[calc(2rem-2px)]"] : "pointer-events-auto")}
      // A little way from the bubble while there is room; with none, the auto margin goes and the bar ends at the message's edge.
      // Stryker disable next-line ConditionalExpression: a bar over the corner is placed by one inset, so these margins would move it nowhere.
      style={beside === undefined ? undefined : { marginInline: start ? "auto 0.25rem" : "0.25rem auto" }}
    >
      {actions.map((action) => (
        <ActionButton
          key={action.key}
          actionKey={action.key}
          label={action.label}
          shortcut={action.shortcut as readonly string[] | undefined}
          icon={action.icon}
          disabled={action.disabled}
          tabStop={action.key === tabStop}
          platform={platform}
          handlers={handlers}
        />
      ))}
      {hasMenu &&
        (M && !layered ? (
          <M.Menu
            open={menuOpen}
            onOpenChange={setMenuOpen}
            // No tooltip here: one reopened as focus comes back from the menu would cover the bar of
            // the message below, and the row of dots needs no words.
            trigger={
              <Button
                data-ouro-control="message"
                data-ouro-part="menu"
                data-ouro-message-action={MENU_KEY}
                tone="secondary"
                variant="plain"
                size="sm"
                aria-label={menuLabel}
                tabIndex={tabStop === MENU_KEY ? 0 : -1}
                className={iconButton}
              >
                {more}
              </Button>
            }
          >
            {/* The reactions on top, if any, then the rest: with none, just the menu's entries. */}
            <MessageMenuItems M={M} reactions={reactions} entries={menu} label={reactionsLabel} />
          </M.Menu>
        ) : (
          <Button
            data-ouro-control="message"
            data-ouro-part="menu"
            data-ouro-message-action={MENU_KEY}
            tone="secondary"
            variant="plain"
            size="sm"
            aria-label={menuLabel}
            tabIndex={tabStop === MENU_KEY ? 0 : -1}
            className={iconButton}
            aria-haspopup="menu"
            aria-expanded={false}
            // Menu's trigger takes this button's place, and Menu gives it focus when it closes. In a
            // MessageList, the list's one menu opens instead.
            onClick={layered ? (event) => onMenu(event.currentTarget) : openMenu}
          >
            {more}
          </Button>
        ))}
    </div>
  );
  if (beside === undefined) return bar;
  // The room beside the bubble, level with its top, out to the message's edge: 100cqw is the
  // message's width (Message makes it a container) and 100% the bubble's.
  const room: CSSProperties = {
    position: "absolute",
    top: 0,
    ...(start ? { insetInlineEnd: "100%" } : { insetInlineStart: "100%" }),
    width: `calc(100cqw - 100% - ${beside})`,
    display: "flex",
    // Where the bar does not fit, it ends at the message's edge (flex-start, the default, before the user's own bubble).
    justifyContent: start ? undefined : "flex-end",
    pointerEvents: "none",
  };
  return (
    // Stryker disable next-line StringLiteral: the list finds its layer by the attribute alone ([data-ouro-row-layer]), never by its value.
    <div data-ouro-message-actions-room="" data-ouro-row-layer={layered ? "" : undefined} style={room}>
      {bar}
    </div>
  );
}

// Loaded with this file: the list's one bar shows as soon as the pointer is over a message.
// Bars that have had their entrance, so one that moves between messages does not fade in again.
const entered = new WeakSet<Element>();
// A beside bar sits inside a room wrapper that carries no transition of its own; the toolbar inside it is what fades in and out.
const barOf = (host: HTMLElement) => host.querySelector("[data-ouro-message-actions]");
const layerClass =
  "z-10 flex items-center gap-1 rounded-ouro-lg bg-popover p-0.5 text-popover-foreground ring-1 ring-border/60 shadow-(--shadow-lg) forced-colors:border forced-colors:border-solid " +
  // Fades in as it first shows (the layer marks it data-entering for its first frame, an attribute of its own: the starting style is gone before the transition begins) and out as the pointer leaves, which the layer waits for before it unmounts the bar. Opacity alone moves, so reduced motion keeps it.
  "transition-opacity duration-(--ouro-duration-fast) ease-(--ouro-ease-out) data-entering:opacity-0 data-ending-style:pointer-events-none data-ending-style:opacity-0";

/**
 * A MessageList's shared action bar and menu: the bar on the message the pointer is over (or that
 * has keyboard focus, or was tapped), in that message's place for it, and the menu, which opens from
 * the bar's menu button, a right-click on a message, or `Shift+F10` or the context-menu key on one.
 * The list renders this once, whatever its length, and loads it with the first message that has
 * actions.
 *
 * @internal
 */
export function MessageBarLayer({ scroller, layer }: { scroller: RefObject<HTMLElement | null>; layer: RowLayer<MessageBarData> }): JSX.Element {
  // The menu that opened, with Menu's code, which comes before it opens.
  const [shown, setShown] = useState<{ row: HTMLElement; data: MessageBarData } | null>(null);
  // The bar has finished fading out and is out of the page; its element stays, as it always has, for the next message.
  // Stryker disable next-line BooleanLiteral: before the first showing nothing is shown or ending, and that showing clears parked in its own render, so either start reads alike.
  const [parked, setParked] = useState(false);
  const [opened, setOpened] = useState<{ M: MenuModule; row: HTMLElement; data: MessageBarData; anchor: MenuAnchor; open: boolean } | null>(null);
  // A virtual element for where the menu opens: the bar goes as it opens, so a box measured now.
  const show = (row: HTMLElement, data: MessageBarData, anchor: MenuAnchor) => {
    const open = (Loaded: MenuModule) => {
      hover.hold(true);
      // The bar goes as the menu opens, with no fade: focus is leaving it for the menu and comes back to the message.
      setParked(true);
      setOpened({ M: Loaded, row, data, anchor, open: true });
    };
    // Loaded already (the bar's first showing loads it), it opens within this event, before the next frame.
    if (menuLoaded) flushSync(() => open(menuLoaded!));
    else void loadMenu(open);
  };
  const fromRow = (row: HTMLElement, at: RowMenuAt) => {
    const data = layer.get(row)!;
    if (!hasMenuEntries(data)) return false;
    // From the keyboard, at the message's end: where its bar's menu button would be. A message with menu entries has a bar, so its slot is there in the message.
    const box = data.slot()!;
    show(row, data, at ?? frozen(box));
    return true;
  };
  const hover = useRowHover(scroller, layer, { menu: fromRow });
  const data = hover.row ? layer.get(hover.row) : undefined;
  const slot = data?.slot() ?? null;
  // One bar for the list, drawn once and moved from message to message: its element goes into the slot of the message it
  // is on, and out of the page while it is on none. Moving to another message only updates it, so it is in place within
  // the pointer's event, before the next frame, even on a slow computer; drawing a new bar for each would build every
  // button and tooltip again.
  const [host] = useState(() =>
    // Stryker disable next-line ConditionalExpression,StringLiteral: no browser has an undefined document, so the test browsers cannot reach the server-render branch (null); the host's className is on the next line, where its mutants are tested.
    typeof document === "undefined"
      ? /* istanbul ignore next @preserve -- server only */ null
      : barHost(),
  );
  // Stryker disable next-line ConditionalExpression,LogicalOperator: the slot is found only through the row's data, and the data only through the row, so a slot holds the other two.
  const on = hover.row !== null && data !== undefined && slot !== null ? { row: hover.row, data } : null;
  // Each message gives the layer a new data object on every render, so new data comes with a move to another message too.
  if (on !== null && (shown === null || shown.data !== on.data)) setShown(on);
  if (on !== null && parked) setParked(false);
  // The message a bar beside its bubble is on measures its width (100cqw) while the bar is there, and only then: the browser
  // styles a container's insides as it lays the container out, which a list paid for each message it drew as it opened.
  const [contained] = useState<{ row: HTMLElement | null }>(() => ({ row: null }));
  // The pointer left: the bar stays in the message it was on while it fades, and goes when its transition ends (at once when none runs).
  // Stryker disable next-line ConditionalExpression: forcing shown !== null to true only matters while shown is actually null, before any
  // bar has ever rendered; the layout effect it lets through then finds an unattached, childless host with no animations, so it only
  // schedules an early setParked(true) that the first real hover clears (on !== null && parked resets it) before anything paints.
  const ending = shown !== null && on === null && !parked;
  // A fading bar is still on its message, which stays its container until the bar is gone, so the bar beside the bubble holds its place.
  const active = on ?? (ending ? shown : null);
  useLayoutEffect(() => {
    /* istanbul ignore if @preserve -- server only */
    // Stryker disable next-line ConditionalExpression: the host is null only where there is no document (a server's render), and layout effects run only in a browser.
    if (host === null) return;
    if (slot !== null) {
      if (host.parentNode !== slot) slot.appendChild(host);
    } else {
      // Stryker disable next-line ConditionalExpression,OptionalChaining: shown is null only before the first show, when host has never had a parent, so host.parentNode is null exactly when shown is; once shown, parked stays true from the moment this call clears host until the next real hover reattaches it, so host.parentNode is never null while parked is false.
      if (shown === null || parked || !host.parentNode?.isConnected) host.parentNode?.removeChild(host);
    }
    // The portal renders the bar in the same commit shown first holds data (the render above corrects shown synchronously
    // before any commit), so a slot (which needs on, which needs shown to already match) never finds the host without a
    // bar already in it: barOf(host) holds whenever slot !== null does.
    if (slot !== null) {
      const bar = barOf(host)!;
      if (!entered.has(bar)) {
        entered.add(bar);
        // Styled transparent for one painted frame, then cleared, so the opacity runs as a transition without
        // the commit forcing the browser to style the page early to read it.
        // Stryker disable next-line StringLiteral: the stylesheet reads the attribute's presence, never its value.
        bar.setAttribute("data-entering", "");
        requestAnimationFrame(() => requestAnimationFrame(() => bar.removeAttribute("data-entering")));
      }
    }
    contain(contained, active !== null && active.data.beside !== undefined ? active.row : null);
  });
  useLayoutEffect(() => {
    if (!ending) return;
    let current = true;
    const bar = barOf(host!);
    // Stryker disable next-line OptionalChaining,ArrayDeclaration: the bar is in the host while it ends (it was shown), and an element always answers getAnimations, so the fallback list is never read.
    /* istanbul ignore next @preserve -- same invariant: the bar is in the host while it ends, so the optional chain and the fallback list are never read */
    // A bar behind a modal (aria-hidden or inert) has no fade to wait for, and asking would force a style recalculation as the modal opens.
    const running = host!.closest('[aria-hidden="true"], [inert]') === null ? (bar?.getAnimations() ?? []) : [];
    void Promise.allSettled(running.map((animation) => animation.finished)).then(() => {
      if (!current) return;
      // The next showing fades in again: the bar stays in the host while it ends, so bar is never null here.
      entered.delete(bar!);
      setParked(true);
    });
    return () => {
      current = false;
    };
  }, [ending, host]);
  // Stryker disable next-line ArrayDeclaration: host and contained are state that is never set, so [host, contained] and [] run this effect alike.
  useLayoutEffect(() => () => (host!.remove(), contain(contained, null)), [host, contained]);
  // The menu's code, once the bar first shows, so the menu then opens at once.
  // Stryker disable next-line ConditionalExpression,EqualityOperator: the layer mounts as the first row takes it, and the bar shows in that same commit or the next, so fetching a moment before it shows is the same fetch.
  const showing = slot !== null;
  useEffect(() => {
    // Stryker disable next-line ConditionalExpression: the layer mounts as the first row takes it, and the bar shows in that same commit or the next, so fetching a moment before it shows is the same fetch.
    if (showing) void loadMenu();
  }, [showing]);
  const close = (open: boolean) => {
    /* istanbul ignore if @preserve -- Base UI asks this only to close: show() opens the menu */
    // Stryker disable next-line ConditionalExpression: the menu is opened by show() and asks only to close.
    if (open) return;
    hover.hold(false);
    setOpened((previous) => previous && { ...previous, open: false });
  };
  return (
    <>
      {
        // The portal is there from the layer's first render, empty until a message is shown: React gives a portal's
        // element its event listeners the first time it renders into it, and in WebKit a wheel listener restyles the
        // whole page (151 ms on a long conversation), which then landed on the pointer's first move onto a message.
        // Stryker disable next-line ConditionalExpression: the host is null only where there is no document (a server's render), and the layer arrives in a browser.
        host !== null &&
        createPortal(
          shown !== null && <MessageActionBar
            row={shown.row}
            ending={ending}
            actions={shown.data.actions}
            menu={shown.data.menu}
            reactions={shown.data.reactions}
            label={shown.data.label}
            menuLabel={shown.data.menuLabel}
            start={shown.data.start}
            post={shown.data.post}
            beside={shown.data.beside}
            onMenu={(button) => show(shown.row, shown.data, frozen(button))}
          />,
          host,
        )}
      {opened !== null && (
        <opened.M.Menu
          anchor={opened.anchor}
          open={opened.open}
          onOpenChange={close}
          aria-label={opened.data.menuName}
          returnFocus={opened.row}
          side="bottom"
          align="end"
        >
          <MessageMenuItems M={opened.M} reactions={opened.data.reactions} entries={opened.data.menu} label={opened.data.reactionsLabel} />
        </opened.M.Menu>
      )}
    </>
  );
}

/** Moves the size container, for the room beside a bubble, from the message it was on to `row`, or takes it off when `row` is null. */
function contain(contained: { row: HTMLElement | null }, row: HTMLElement | null): void {
  // Stryker disable next-line ConditionalExpression: taking the container off a row and putting it back leaves the same style; this only spares the writes on each render.
  if (contained.row === row) return;
  const previous = contained.row;
  if (previous !== null) {
    previous.style.removeProperty("container-type");
    if (previous.getAttribute("style") === "") previous.removeAttribute("style");
  }
  row?.style.setProperty("container-type", "inline-size");
  contained.row = row;
}

const hasMenuEntries = (data: MessageBarData) => (data.menu !== undefined && data.menu.length > 0) || (data.reactions !== undefined && data.reactions.length > 0);

/**
 * The element the list's one bar renders into, moved from message to message: it draws no box of its own, and its
 * marker tells the list that a change in it, or its move, is the bar's alone.
 *
 * @claim "it draws no box of its own" registry/ouro/components/ouro/message/message-list.actions.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list.actions.test.tsx::MessageList actions > opens the menu within the event once its code has loaded, and draws the bar's host as no box of its own)
 */
function barHost(): HTMLSpanElement {
  const host = document.createElement("span");
  host.className = "contents";
  // Stryker disable next-line StringLiteral: the list finds the host by the attribute alone ([data-ouro-message-bar-slot]), never by its value.
  host.dataset["ouroMessageBarSlot"] = "";
  return host;
}

/** An element's box as it is now, for a menu that stays where it opened after the element goes. */
function frozen(element: Element): MenuAnchor {
  const box = element.getBoundingClientRect();
  return { getBoundingClientRect: () => box };
}

/** A row of dots: more actions. */
function MoreIcon(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
      <circle cx="5" cy="12" r="1.75" />
      <circle cx="12" cy="12" r="1.75" />
      <circle cx="19" cy="12" r="1.75" />
    </svg>
  );
}

// How far the messages slide to show their times, in px: past it they resist. The times stand in the column it opens,
// their end at the list's own 16px padding.
const SLIDE = 72;
// Lines are 16px tall, so a time's middle is 8px below its top.
const HALF_LINE = 8;
// A swipe that has had no wheel event for this long, in ms, has ended: the fingers have lifted.
const WHEEL_REST = 160;
// A wheel's line mode counts lines, not px.
const WHEEL_LINE = 16;

/** One shown time: its words, where its middle meets its bubble's, and the side its bubble leaves open, for reduced motion. */
interface ShownTime {
  text: string;
  top: number;
  side: CSSProperties;
}

/**
 * The handlers the list's scroller passes its own pointer and wheel events to, set once the slide has loaded.
 * @internal
 */
export interface MessageTimeSlideHandle {
  press(event: ReactPointerEvent<HTMLElement>): void;
  wheel(event: WheelEvent): void;
}

/**
 * Slide to see times: a horizontal drag, or a two-finger swipe, on the conversation slides every message aside together
 * to show its time in the column it opens, resisting past it and springing back on release. With reduced motion the
 * times fade in beside their bubbles and nothing slides. It adds no listener of its own until the first drag: the list's
 * scroller hands it the events it gets anyway, and it lays out times only while they show.
 * @claim "Slide to see times: a horizontal drag" registry/ouro/components/ouro/message/message-list.slide.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list.slide.test.tsx::MessageList slide to see times > slides every bubble aside with a drag to show its time in the trailing margin, resists past its width, and springs back)
 * @claim "Slide to see times: a horizontal drag" registry/ouro/components/ouro/message/message-list.slide.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list.slide.test.tsx::MessageList slide to see times > slides with a horizontal two-finger swipe, never with a vertical one, and springs back once the swipe rests)
 * @claim "It adds no listener of its own" registry/ouro/components/ouro/message/message-list.slide.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list.slide.test.tsx::MessageList slide to see times > adds no listener and draws no time until the reader slides)
 * @internal
 */
export function MessageTimeSlide({ handleRef, scroller, content, reduced }: { handleRef: RefObject<MessageTimeSlideHandle | null>; scroller: RefObject<HTMLElement | null>; content: RefObject<HTMLElement | null>; reduced: () => boolean }): JSX.Element | null {
  const [shown, setShown] = useState<ShownTime[] | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [slide] = useState(() => {
    let offset = 0;
    let base = 0;
    let sign = 1;
    // Stryker disable next-line BooleanLiteral: show() sets it from reduced() before anything reads it.
    let still = false;
    let running: SpringHandle | null = null;
    let wheelTotal = 0;
    let wheelTimer = 0;
    let held = false;
    const list = () => content.current!;
    // The times fade in as they show, and with reduced motion fade out on release.
    const open = (on: boolean) => {
      const layer = layerRef.current;
      if (!layer) return;
      layer.toggleAttribute("data-open", on);
      // Stryker disable next-line StringLiteral: an empty opacity drops the inline 0 for the default, 1, the same as "1".
      if (on) layer.style.opacity = "1";
      else layer.style.opacity = "0";
    };
    const direction = () => (getComputedStyle(list()).direction === "rtl" ? -1 : 1);
    const draw = (to: number) => {
      offset = to;
      // Stryker disable next-line ArithmeticOperator: sign is 1 or -1, so dividing by it is multiplying by it.
      if (!still) list().style.transform = `translateX(${-to * sign}px)`;
    };
    // Stryker disable next-line EqualityOperator: at SLIDE both branches give SLIDE, as rubberband(0) is 0.
    const shape = (pulled: number) => (pulled <= SLIDE ? pulled : SLIDE + rubberband(pulled - SLIDE, scroller.current!.clientWidth));
    const hide = () => {
      offset = 0;
      running = null;
      const element = list();
      element.style.transform = "";
      element.style.userSelect = "";
      scroller.current!.style.overflowX = "";
      setShown(null);
    };
    const show = () => {
      if (running) {
        offset = running.stop().value;
        running = null;
      }
      // Already showing: a new drag or swipe takes them from where they are.
      if (offset > 0) {
        // Stryker disable next-line ConditionalExpression: sliding, the times stay open until they hide, so opening them again changes nothing.
        if (still) open(true);
        return;
      }
      const element = list();
      still = reduced();
      const view = scroller.current!.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      const middle = (box.left + box.right) / 2;
      const times: ShownTime[] = [];
      // Only the messages in view: a long, windowed conversation lays out what the reader can see.
      for (const message of element.querySelectorAll<HTMLElement>(':scope > [data-ouro-message-list-slot] > [data-ouro="message"]')) {
        // A message of pictures or files alone hides its empty bubble: its time sits by the message.
        const bubble = (message.querySelector<HTMLElement>("[data-ouro-message-content]:not([hidden])") ?? message).getBoundingClientRect();
        const text = message.querySelector("[data-ouro-message-header] time")?.textContent;
        // Stryker disable next-line EqualityOperator: a bubble that only touches the view's edge has its time centred beside it, wholly outside the view, where the scroller clips it.
        if (!text || bubble.bottom < view.top || bubble.top > view.bottom) continue;
        const top = bubble.top + bubble.height / 2 - box.top - HALF_LINE;
        // Reduced motion: beside the bubble, on the side it leaves open; sliding, in the column past the list's end.
        const side: CSSProperties = !still
          ? { insetInlineEnd: 16 - SLIDE }
          : // Stryker disable next-line EqualityOperator: a bubble sits against one edge of the list, never at its middle, where both sides are as near.
            (bubble.left + bubble.right) / 2 < middle
            ? { left: bubble.right - box.left + 8 }
            : { right: box.right - bubble.left + 8 };
        times.push({ text, top, side });
      }
      // The list's box holds the times, and the scroller clips them, while they show.
      element.style.transform = "translateX(0px)";
      scroller.current!.style.overflowX = "hidden";
      setShown(times);
    };
    const release = (velocity: number) => {
      if (still) {
        open(false);
        // Let go before the times were drawn: nothing to fade.
        const layer = layerRef.current;
        if (!layer) return hide();
        // Gone once the fade has run. A new swipe that shows them meanwhile reverses the fade, which cancels it, so they stay.
        void Promise.all(layer.getAnimations().map((animation) => animation.finished)).then(hide, () => undefined);
        return;
      }
      running = spring({ from: offset, to: 0, velocity, element: list(), onUpdate: draw, onRest: hide, reduced: false });
    };
    // A drag that starts toward the list's end, with nothing showing, is not this gesture.
    const begin = (delta: number) => {
      sign = direction();
      // Stryker disable next-line EqualityOperator,ArithmeticOperator: useDrag starts a drag only once it has moved its threshold along the axis, so delta is never 0, and sign is 1 or -1, so multiplying by it is dividing by it.
      if (delta * sign >= 0 && offset === 0) return false;
      show();
      base = offset;
      return true;
    };
    // A finger that comes down on the slide as it springs back holds it where it shows (MC-06); one that lifts without
    // dragging lets it spring back from there.
    let caught = false;
    const catchIt = () => {
      if (!running) return;
      offset = running.stop().value;
      running = null;
      caught = true;
    };
    const letGo = () => {
      if (!caught) return;
      caught = false;
      release(0);
    };
    // Unmounted mid-slide: nothing is left to run against a list that is gone.
    const stop = () => {
      running?.stop();
      window.clearTimeout(wheelTimer);
    };
    // A mouse's drag selects no text while it slides.
    const grab = () => void (list().style.userSelect = "none");
    return { open, stop, grab, draw, shape, show, release, begin, catchIt, letGo, base: () => base, sign: () => sign, held: (on?: boolean) => (on === undefined ? held : (held = on)), wheel(event: WheelEvent) {
      const scale = event.deltaMode === 1 ? WHEEL_LINE : 1;
      if (!wheelTimer) {
        // Stryker disable next-line ConditionalExpression: sign only ever comes from direction(), so reading it again while the slide is open gives the same value.
        if (offset === 0) sign = direction();
        // Mostly sideways, toward the list's end, and not inside something that scrolls sideways itself.
        if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) || Math.sign(event.deltaX) !== sign || sideways(event.target as Element, scroller.current!)) return;
        show();
        wheelTotal = offset;
      }
      window.clearTimeout(wheelTimer);
      // Stryker disable next-line ArithmeticOperator: sign is 1 or -1, so multiplying by it is dividing by it.
      const toward = event.deltaX * sign;
      wheelTotal = Math.max(0, wheelTotal + toward * scale);
      draw(shape(wheelTotal));
      wheelTimer = window.setTimeout(() => {
        wheelTimer = 0;
        release(0);
      }, WHEEL_REST);
    } };
  });
  const drag = useDrag({
    axis: "x",
    onPress: slide.catchIt,
    onPressEnd: slide.letGo,
    onStart: ({ delta, event }) => {
      if (!slide.begin(delta)) return false;
      if (event.pointerType === "mouse") {
        // Stryker disable next-line OptionalChaining: getSelection() is null only in a document with no browsing context, where no pointer event fires.
        getSelection()?.removeAllRanges();
        slide.grab();
      }
      return undefined;
    },
    onMove: ({ delta }) => {
      // Stryker disable next-line ArithmeticOperator: sign is 1 or -1, so multiplying by it is dividing by it.
      const pulled = delta * slide.sign();
      slide.draw(slide.shape(Math.max(0, slide.base() - pulled)));
    },
    onEnd: ({ velocity }) => slide.release(slide.sign() === 1 ? -velocity : velocity),
  });
  useLayoutEffect(() => {
    handleRef.current = {
      press(event) {
        const target = event.target as Element;
        if (target.closest('[data-ouro="swipe-actions"]')) return;
        if (event.pointerType === "mouse" && target.closest('[data-ouro-message-content], a, button, input, select, textarea, [contenteditable]')) return;
        // A finger's moves are the drag's once it has begun, so the browser makes no fling of them: that listener joins at the first press.
        if (!slide.held()) {
          slide.held(true);
          drag.ref(scroller.current);
        }
        drag.onPointerDown(event);
      },
      wheel: slide.wheel,
    };
  });
  // Stryker disable next-line ArrayDeclaration: slide is made once, in useState, so the effect runs once either way.
  useEffect(() => slide.stop, [slide]);
  useLayoutEffect(() => {
    if (!shown) return;
    // Laid out at 0 first, so the opacity transitions in.
    void layerRef.current!.offsetWidth;
    slide.open(true);
  }, [shown, slide]);
  if (!shown) return null;
  return createPortal(
    <div
      ref={layerRef}
      aria-hidden="true"
      data-slot="message-list-times"
      data-ouro-part="times"
      className="pointer-events-none absolute inset-x-0 top-0 h-0 text-xs leading-4 tabular-nums text-[color-mix(in_oklab,var(--muted-foreground)_80%,var(--foreground))]"
      style={{ opacity: 0, transition: "opacity var(--ouro-duration-fast) ease" }}
    >
      {shown.map((time, index) => (
        <time key={index} data-slot="message-list-time" className="absolute whitespace-nowrap" style={{ top: time.top, ...time.side }}>
          {time.text}
        </time>
      ))}
    </div>,
    content.current!,
  );
}

/** Whether `target` is inside something that scrolls sideways itself (a wide table, code), below the list's scroller: its swipe is its own. */
function sideways(target: Element, scroller: Element): boolean {
  for (let at: Element | null = target; at && at !== scroller; at = at.parentElement) {
    if (at.scrollWidth > at.clientWidth && /auto|scroll/.test(getComputedStyle(at).overflowX)) return true;
  }
  return false;
}
