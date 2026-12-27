"use client";

import { CssPanel } from "@/registry/ouro/lib/ouro/css-panel";
import {
  isValidElement,
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useSyncExternalStore,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type JSX,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import { flushSync } from "react-dom";
import { Avatar, AvatarGroup, type AvatarMember } from "@/registry/ouro/components/ouro/avatar/avatar";
import { groupChatWith } from "@/registry/ouro/components/ouro/avatar/avatar-styles";
import { dropIndex, fillLabel, moveItem } from "@/registry/ouro/components/ouro/reorderable/reorderable-styles";
import type { MenuAnchor, MenuEntry } from "@/registry/ouro/components/ouro/menu/menu";
import { TouchTarget } from "@/registry/ouro/lib/ouro/touch-target";
import { UnreadDot } from "@/registry/ouro/components/ouro/unread-dot/unread-dot";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { announce } from "@/registry/ouro/lib/ouro/announce";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { lazyImport } from "@/registry/ouro/lib/ouro/lazy-import";
import { spring, type SpringHandle } from "@/registry/ouro/lib/ouro/spring";
import { useDrag } from "@/registry/ouro/lib/ouro/use-drag";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

type MenuModule = typeof import("@/registry/ouro/components/ouro/menu/menu-lazy");

// Menu's code, loaded once, as the first row with a menu renders, so a press opens the menu at once.
let menuLoaded: MenuModule | undefined;
const loadMenu = lazyImport(() => import("@/registry/ouro/components/ouro/menu/menu-lazy"), (module) => (menuLoaded = module));

// How long a finger rests on a row, in ms, before its menu opens, as a long press does on a phone.
const LONG_PRESS = 500;
// How far a finger may drift, in px, and still be pressing rather than scrolling.
const PRESS_SLOP = 10;

const hasMenu = (item: { menu?: readonly MenuEntry[] | undefined }) => item.menu !== undefined && item.menu.length > 0;

/**
 * One item at the end of a row's line (its status, mark or unread dot). It opens and closes its width, so a flag or an
 * unread count that comes or goes moves the title beside it over a moment instead of snapping it; it keeps what it
 * showed while it closes, and leaves the tree once closed.
 */
function EndSlot({ show, children }: { show: boolean; children: ReactNode }): JSX.Element | null {
  const last = useRef(children);
  const [held, setHeld] = useState<ReactNode>(null);
  const [mounted, setMounted] = useState(show);
  const [entering, setEntering] = useState(false);
  useLayoutEffect(() => {
    if (show) last.current = children;
  });
  useLayoutEffect(() => {
    if (!show && mounted) setHeld(last.current);
  }, [show, mounted]);
  if (show && !mounted) {
    setMounted(true);
    setEntering(true);
  }
  if (!mounted) return null;
  return (
    <span
      data-slot="conversation-list-end-slot"
      // Stryker disable next-line StringLiteral: any value of a presence attribute styles the same.
      data-open={show ? "" : undefined}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && event.propertyName === "opacity" && !show) setMounted(false);
      }}
      className={
        "grid min-w-0 shrink-0 grid-cols-[0fr] -ms-2 opacity-0 data-open:ms-0 data-open:grid-cols-[1fr] data-open:opacity-100 " +
        "transition-[grid-template-columns,margin-inline-start,opacity] duration-(--ouro-duration-base) ease-(--ouro-ease-out) " +
        "motion-reduce:transition-[opacity] motion-reduce:duration-(--ouro-duration-fast) " +
        (entering ? "data-open:starting:ms-[-0.5rem] data-open:starting:grid-cols-[0fr] data-open:starting:opacity-0" : "")
      }
    >
      <span data-slot="conversation-list-end-slot-content" className="flex min-w-0 items-center [overflow:clip_visible]">{show ? children : held}</span>
    </span>
  );
}

/** An element's box as it is now, for a menu that stays where it opened after the row goes. */
function frozen(element: Element): MenuAnchor {
  const box = element.getBoundingClientRect();
  return { getBoundingClientRect: () => box };
}

/** What a {@link ConversationList} row shows of a conversation, whichever way its title comes. */
export interface ConversationListItemFields {
  /** Identifies the conversation; `onSelect` receives it. */
  id: string;
  /**
   * A quiet tag right after the title, such as "AI agent" for an agent or "Guest": small and muted, not a badge, and
   * read after the title ("Halden, AI agent"). In a narrow row the title shortens and the tag stays whole.
   * @claim "In a narrow row the title" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > shows a quiet name tag after the title, read after it, and shortens the title first)
   * @claim "A quiet tag right after the" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > shows a quiet name tag after the title, read after it, and shortens the title first)
   */
  nameTag?: string | undefined;
  /**
   * A muted name after the title, on its line, such as the team a channel belongs to: "Design
   * reviews · Launch team". Text, or content such as `<EmojiText>` to draw its emoji as pictures.
   * It shows whole or not at all: when the row has no room for it, the title keeps the room and the
   * where is hidden, never cut to a fragment; screen readers still read it. Leave it out where a
   * section's title already names it.
   * @claim "It shows whole or not at all" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > shows the where whole or not at all, never cut, and gives it up before the title)
   */
  where?: ReactNode;
  /** A second line under the title, such as the group a topic belongs to. */
  subtitle?: string | undefined;
  /**
   * A line between the title and the preview that says what happened and where, as an activity
   * feed shows it: the title names the person, this line "mentioned you in Design reviews", and
   * the preview the message. Text, or content such as `<EmojiText>`. It keeps to `density="compact"`.
   *
   * @claim "A line between the title and the preview" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > shows a context line between the title and the preview, which the mark ends when there is no preview)
   */
  context?: ReactNode;
  /** The latest message, cut to one line. `density="compact"` hides it. */
  preview?: ReactNode;
  /**
   * The first words of a message the person started here and has not sent. They show in place
   * of the preview after `draftLabel` ("Draft:"), in the destructive tone as chat apps mark a
   * draft, so a half-written reply is visible from the list. `density="compact"` hides it with
   * the preview.
   *
   * @claim "They show in place of the preview" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > shows a draft in place of the preview, after its label in the destructive tone, and hides it when compact)
   */
  draft?: ReactNode;
  /** When the latest message arrived, already formatted ("9:41", `<RelativeTime>`). */
  time?: ReactNode;
  /** With a `context` line, keep the time on the title line opposite the name, as a mail list does, instead of moving it to the row's last line. */
  timeOnTitle?: boolean | undefined;
  /** There are messages the person has not read: the title is bold and a dot shows. */
  unread?: boolean | undefined;
  /**
   * A small status mark beside the time, in the muted color, such as a pin or a muted bell. It sits in the row's trailing
   * column, never before the title, so every row's title starts at the same left edge. Give it a name (`role="img"` and
   * `aria-label`) when it means something.
   *
   * @claim "It sits in the row's trailing" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > shows a status mark beside the time in the muted color, so every title starts at the same left edge)
   */
  status?: ReactNode;
  /** Small marks after the title, such as a `<Badge>`. */
  badges?: ReactNode;
  /**
   * The row's mark, at the end of its last line under the time: a mention `<Badge>`, "in 10 min" before a meeting.
   * It takes the unread dot's place; screen readers still hear `unreadLabel`. Words show small and muted, like the
   * time. It keeps to the line's height, so the row stays the height of the others.
   */
  mark?: ReactNode;
  /**
   * The avatar: a picture's URL, or an element to show instead, such as an `<Avatar>` with the person's presence.
   * Without it the avatar shows the title's initials; `false` hides the avatar. A person gets their `<Avatar>`, a
   * group chat its `members` (with `avatar` as a picture the group set for itself), and a team or a channel
   * `<Avatar shape="square">`, so a group chat never looks like a channel. An `<AvatarGroup>` is a row of faces,
   * wider than the avatar: it warns in development and names `members`.
   * @claim "so a group chat never looks like a channel" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList group chats > draws a group chat's avatar from its members, at the list's size)
   * @claim "it warns in development and names `members`" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList group chats > names members when a row's avatar is an AvatarGroup)
   */
  avatar?: string | ReactElement | false | undefined;
  /**
   * A group chat's members: the row's avatar is the group, drawn from their pictures or initials as
   * `<Avatar members>` draws it, at the list's size. Screen readers hear who is in it after the title.
   * @claim "the row's avatar is the group" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList group chats > draws a group chat's avatar from its members, at the list's size)
   */
  members?: readonly AvatarMember[] | undefined;
  /** The `id` of the section in `sections` the row shows under. Rows without a section come first, before the headers. */
  section?: string | undefined;
  /**
   * The row's own menu, as `Menu` entries: what a right-click, a long press, Shift+F10 or the Menu key on the row opens, such
   * as Mark as read, Pin and Mute. It opens at the pointer, or beside the row from the keyboard, and focus goes back to the
   * row when it closes, or to the row now in its place when an entry took the row away (Archive). A row the list stops
   * drawing while its menu is open (scrolled far away) keeps the menu where it opened. A row without one keeps the
   * browser's own menu.
   * @claim "or to the row now in its place when an entry took the row away" registry/ouro/components/ouro/conversation-list/conversation-list.hover.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.hover.test.tsx::ConversationList actions > hands focus to the row now in its place when a menu entry takes its row away)
   */
  menu?: readonly MenuEntry[] | undefined;
  /**
   * The row's quick actions, such as Archive, Delete and Flag: icon buttons with names
   * (`<Button variant="plain" size="sm" aria-label="Archive">`). They float in a small raised bar at the row's end, shown while
   * a mouse rests on the row, keyboard focus is on it or on them, or a menu of theirs is open; the time and the row's
   * other end marks fade under the bar, and the row keeps its size.
   * The Right arrow on the row reaches them, Left and Right move between them, and Left from the first or Escape goes back to the row;
   * the list stays one Tab stop. A press on one runs it and leaves the open conversation as it was, and one that takes its
   * row away hands focus to the row now in its place. Where nothing
   * hovers, as on a touch screen, a hidden bar lets a tap through to the row: give the row a `menu` with the same commands,
   * which a long press opens. With a `menu` too, the more button ends the bar.
   * @claim "They float in a small raised" registry/ouro/components/ouro/conversation-list/conversation-list.hover.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.hover.test.tsx::ConversationList actions > shows a row's actions in a raised bar over its end on hover and on keyboard focus, and the row holds still, in a %s list)
   * @claim "The Right arrow on the row" registry/ouro/components/ouro/conversation-list/conversation-list.hover.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.hover.test.tsx::ConversationList actions > reaches the actions with the arrow keys from the row, out of the Tab order, and goes back with Left or Escape)
   * @claim "A press on one runs it" registry/ouro/components/ouro/conversation-list/conversation-list.hover.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.hover.test.tsx::ConversationList actions > runs an action without choosing its row, and keeps the bar while a menu of its actions is open)
   * @claim "one that takes its row away hands focus" registry/ouro/components/ouro/conversation-list/conversation-list.hover.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.hover.test.tsx::ConversationList actions > hands focus to the row now in its place when an action takes its row away, the row before it at the end, and the empty message after the last)
   * @claim "a hidden bar lets a tap" registry/ouro/components/ouro/conversation-list/conversation-list.touch.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.touch.test.tsx::hides a row's actions from a finger, letting a tap through to the row, and keeps its more button)
   * @claim "the more button ends the bar" registry/ouro/components/ouro/conversation-list/conversation-list.hover.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.hover.test.tsx::ConversationList actions > ends the bar with the more button when the row has a menu too)
   * @example
   * { id: "q3", title: "Jordan Lee", actions: <Button variant="plain" size="sm" aria-label="Archive" onClick={() => archive("q3")}><ArchiveIcon /></Button> }
   */
  actions?: ReactNode;
}

/** A conversation whose title is text. */
export interface ConversationListTextTitle {
  /** The conversation's name: a person, a group or a topic. The avatar's initials come from it. */
  title: string;
  /** The name screen readers hear in place of `title`, and the avatar's initials come from. @default the title */
  name?: string | undefined;
}

/**
 * A conversation whose title is content, such as its name with emoji drawn as pictures
 * (`<EmojiText text={chat.name} catalogue={catalogue} />`), with its name as text beside it.
 */
export interface ConversationListContentTitle {
  /** What the row shows as the conversation's name. */
  title: ReactNode;
  /**
   * The conversation's name as text: what screen readers hear in place of the title, and the
   * avatar's initials come from it.
   *
   * @claim "what screen readers hear in place of the title" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > shows a title and where given as content, with the name screen readers hear and the avatar's initials come from)
   */
  name: string;
}

/** One conversation in a {@link ConversationList}: its title as text, or as content with a `name`. */
export type ConversationListItem = ConversationListItemFields & (ConversationListTextTitle | ConversationListContentTitle);

/** A group of rows in a {@link ConversationList}, under a header that opens and closes it. */
export interface ConversationListSection {
  /** Identifies the section; rows name it in their `section`, and `onSectionOpenChange` receives it. */
  id: string;
  /** The header's words: "Pinned", "Recent". They also name the section's list for screen readers. */
  title: string;
  /** Muted words after the title on the header, such as "your folder". */
  note?: ReactNode;
  /** Whether the section starts open, when the list keeps its state. @default true */
  defaultOpen?: boolean | undefined;
  /** Whether the section is open, when the app keeps the state with `onSectionOpenChange`. */
  open?: boolean | undefined;
  /**
   * The header's menu, opened as a row's is: a right-click, a long press, Shift+F10 or the Menu key on the header, or its
   * "…" button. Pressing the header itself still opens and closes the section. A header without one is unchanged.
   * @example
   * { id: "team", title: "My team", menu: [{ label: "Rename" }, { label: "Delete", tone: "destructive" }] }
   */
  menu?: readonly MenuEntry[] | undefined;
  /**
   * Whether the person can move this section among the other reorderable sections: by dragging its header with a
   * pointer, by its grip button (Space picks it up, the arrow keys move it, Space drops it, Escape puts it back), or
   * with Alt+Up and Alt+Down on the header. Mark only the sections that are the person's own; the rest stay where
   * `sections` puts them. Pressing the header still opens and closes the section. See `onSectionsReorder`.
   * @claim "by dragging its header with a" registry/ouro/components/ouro/conversation-list/conversation-list.reorder.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.reorder.test.tsx::ConversationList section reorder > drags a reorderable header to a new place among the reorderable sections and reports the ids and the move once)
   * @claim "Space picks it up, the arrow keys move it, Space drops it, Escape puts it back" registry/ouro/components/ouro/conversation-list/conversation-list.reorder.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.reorder.test.tsx::ConversationList section reorder > picks a section up with Space on its handle, moves it with the arrows, drops it with Space, and announces each step)
   * @claim "with Alt+Up and Alt+Down on the header" registry/ouro/components/ouro/conversation-list/conversation-list.reorder.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.reorder.test.tsx::ConversationList section reorder > moves a section with Alt and the arrow keys on its header, at once, and keeps focus on the header)
   * @example
   * { id: "favorites", title: "Favorites", reorderable: true }
   */
  reorderable?: boolean | undefined;
  /**
   * Whether a row dragged with a mouse can be dropped into this section, on its header or any of its rows, when the list
   * has `onItemMove`. A row's own section never takes it. Mark the sections the person files conversations in.
   * @claim "A row's own section never takes it" registry/ouro/components/ouro/conversation-list/conversation-list.move.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.move.test.tsx::ConversationList row move > takes a drop on any row of a section, and none over the row's own section, a section that takes no rows or the gap between sections)
   * @example
   * { id: "projects", title: "Projects", acceptsItems: true }
   */
  acceptsItems?: boolean | undefined;
}

/**
 * A section that landed in a new place: its `id`, and where it was and is among the reorderable sections only,
 * in `sections` order.
 */
export interface ConversationListSectionMove {
  id: string;
  from: number;
  to: number;
}

/** What screen readers hear as a section is moved, for other languages: `{label}` is the section's title, `{n}` its place and `{total}` how many sections show and can move. */
export interface ConversationListReorderMessages {
  /** @default "{label} picked up. Position {n} of {total}." */
  pickedUp?: string | undefined;
  /** @default "{label} moved. Position {n} of {total}." */
  moved?: string | undefined;
  /** @default "{label} dropped. Position {n} of {total}." */
  dropped?: string | undefined;
  /** @default "{label} put back. Position {n} of {total}." */
  putBack?: string | undefined;
  /** What the grip button's description says. @default "Press Space to pick up, then use the arrow keys to move, Space to drop, and Escape to cancel." */
  instructions?: string | undefined;
}

export { CONVERSATION_ROW_HEIGHT, CONVERSATION_ROW_HEIGHT_TIGHT, type ConversationListLines } from "./conversation-list-styles";
import { CONVERSATION_ROW_HEIGHT, CONVERSATION_ROW_HEIGHT_TIGHT, planConversationWindow, stepConversationOverscan, type ConversationListLines } from "./conversation-list-styles";

/** How much room a list gives its rows: `roomy` spaces them by the theme's minimum gap, `tight` packs them closer. */
export type ConversationListSpacing = "roomy" | "tight";
/** The density of the rows. */
export type ConversationListDensity = "comfortable" | "compact";

/** The props ConversationList adds to the `<div>` attributes it passes through. */
export interface ConversationListOwnProps {
  /** What the list is, for screen readers ("Conversations"). Required, so the list has a name. */
  label: string;
  /** The conversations, in the order they show. */
  items: readonly ConversationListItem[];
  /** The headers the rows group under, in order. A row names its header in `section`, and a section without rows is left out. */
  sections?: readonly ConversationListSection[] | undefined;
  /** Called with a section's `id` and whether it is now open, when its header is pressed. */
  onSectionOpenChange?: ((id: string, open: boolean) => void) | undefined;
  /**
   * Called when a `reorderable` section lands in a new place, with the ids of the reorderable sections in their
   * new order and the move. The list shows the new order at once, and keeps it until `sections` arrives in another
   * order; the app saves it. A keyboard move calls it once, on drop; a drag, on release.
   * @claim "The list shows the new order at once, and keeps it until" registry/ouro/components/ouro/conversation-list/conversation-list.reorder.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.reorder.test.tsx::ConversationList section reorder > shows the app's order at once and follows a different order the app passes later)
   * @example
   * <ConversationList sections={[{ id: "favorites", title: "Favorites", reorderable: true }]} onSectionsReorder={(ids, move) => save(ids)} />
   */
  onSectionsReorder?: ((ids: string[], move: ConversationListSectionMove) => void) | undefined;
  /**
   * Called with a row's `id` and a section's when the person drags the row with a mouse onto a section that
   * `acceptsItems`. While it is dragged the row follows the pointer and the section it would land in is highlighted, its
   * header and its rows; Escape puts it back. A click still selects the row, and a finger or pen still scrolls and
   * long-presses it. The app moves the row: the list shows it where `items` puts it. Give the row a `menu` entry that
   * moves it too, for the keyboard and screen readers.
   * @claim "While it is dragged the row follows the pointer" registry/ouro/components/ouro/conversation-list/conversation-list.move.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.move.test.tsx::ConversationList row move > lifts a row dragged with a mouse, lights the section under the pointer, its header and its rows, and reports the row and the section once on release)
   * @claim "Escape puts it back" registry/ouro/components/ouro/conversation-list/conversation-list.move.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.move.test.tsx::ConversationList row move > puts the row back and reports nothing on Escape or a cancelled pointer)
   * @claim "A click still selects the row, and a finger or pen still scrolls" registry/ouro/components/ouro/conversation-list/conversation-list.move.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.move.test.tsx::ConversationList row move > selects a row on a click and not on the click that ends a drag, and drags no row with a finger or pen)
   * @example
   * <ConversationList sections={[{ id: "projects", title: "Projects", acceptsItems: true }]} onItemMove={(id, section) => file(id, section)} />
   */
  onItemMove?: ((id: string, sectionId: string) => void) | undefined;
  /**
   * Whether a row dragged with a mouse can also be dropped on elements outside the list that carry `data-drop-id="<id>"`,
   * such as the folders of a sidebar. The row then follows the pointer on both axes, the element under the pointer is marked
   * `data-drop="into"` for you to light, and `onItemMove` is called with the row's `id` and that element's. Name the element
   * for screen readers with `data-drop-label`; it is spoken as the section's title is.
   * @default false
   */
  outsideDrops?: boolean | undefined;
  /** The `id` of the open conversation. Its row is highlighted and marked `aria-current`. */
  selectedId?: string | null | undefined;
  /** Whether a changed selection brings its row into view. Disable for an automatic restore that must retain the viewport. @default true */
  revealSelection?: boolean | undefined;
  /**
   * Called with a row's `id` when it is chosen by a click, a tap, Enter or Space. A handler that takes a second
   * parameter also gets the click, so the app can check `event.isTrusted` or `event.metaKey`; a one-parameter
   * handler or a server action gets the `id` alone.
   */
  onSelect: (id: string, event: MouseEvent<HTMLButtonElement>) => void;
  /** What shows when `items` is empty. @default "Nothing here yet" */
  empty?: ReactNode;
  /** `compact` drops the preview line and uses a smaller avatar. @default "comfortable" */
  density?: ConversationListDensity | (string & { 'Use "comfortable" or "compact"': never }) | undefined;
  /**
   * How tall the list's first view is, in pixels: a long list's first render mounts the rows that fit it.
   * Set it when the list sits in a panel much shorter than the window; leave it out and the window's height is used, which is an upper bound.
   */
  firstViewHeight?: number | undefined;
  /** How many lines the rows draw. The list takes their height from it (`CONVERSATION_ROW_HEIGHT`) unless `estimatedRowHeight` is set, and a row keeps at least that height, a row with less to show centred in it, so the rows keep an even pitch. */
  lines?: ConversationListLines | undefined;
  /**
   * How close the rows sit. `roomy` spaces rows by the theme's minimum gap and the lines of a row by a small gap; `tight` packs rows a small gap apart
   * and draws the lines of a row together, so rows take `CONVERSATION_ROW_HEIGHT_TIGHT` with `lines`. Use `tight` where a list has to show more rows in a small panel.
   * @default "roomy"
   */
  spacing?: ConversationListSpacing | undefined;
  /**
   * How tall a row is, in pixels, before it is measured: the first render mounts as many rows as fill the view at this height, and the space of rows not drawn is counted with it.
   * Set it when your rows are shorter than the defaults, so the first view mounts no more rows than it shows; rows taller than it are measured and shift the rows below.
   * @default The row height of the `density`
   */
  estimatedRowHeight?: number | undefined;
  /** What screen readers hear for an unread row's dot, and a closed section's, for other languages. @default "Unread" */
  unreadLabel?: string | undefined;
  /** The words before a row's `draft`, for other languages. @default "Draft:" */
  draftLabel?: string | undefined;
  /** What screen readers hear before a section's title on its grip button, for other languages. @default "Move section" */
  reorderLabel?: string | undefined;
  /** What screen readers hear as a section is picked up, moved, dropped and put back, for other languages. */
  reorderMessages?: ConversationListReorderMessages | undefined;
  /**
   * What screen readers hear when a dragged row lands in a section, for other languages: `{label}` is the row's name and `{section}` the section's title.
   * @default "{label} moved to {section}."
   * @claim "What screen readers hear when a dragged row lands" registry/ouro/components/ouro/conversation-list/conversation-list.move.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.move.test.tsx::ConversationList row move > says where the row landed, in the app's words when it gives them)
   */
  itemMovedMessage?: string | undefined;
  /** What screen readers hear before a row's name on its more button, for other languages. @default "More options for" */
  moreLabel?: string | undefined;
  /** What screen readers hear before a row's name on the bar of its `actions`, for other languages. @default "Actions for" */
  actionsLabel?: string | undefined;
  /**
   * What screen readers hear after a group chat's title, from its `members`' names, for other languages.
   * @default "group chat with" the first two names, then the rest's count ("and 2 others")
   * @claim "the first two names, then the rest's count" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList group chats > draws a group chat's avatar from its members, at the list's size)
   */
  membersLabel?: ((names: readonly string[]) => string) | undefined;
  /** Layout only: width, margins, grid placement (`w-*`). Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. The open conversation is `selectedId`: `<ConversationList selectedId={openId}>`. */
  value?: { 'Use selectedId={openId}': never };
  /** Not a prop. The open conversation is `selectedId`: `<ConversationList selectedId={openId}>`. */
  selected?: { 'Use selectedId={openId}': never };
  /** Not a prop. A chosen row calls `onSelect`: `<ConversationList onSelect={(id) => open(id)}>`. */
  onValueChange?: { 'Use onSelect={(id) => open(id)}': never };
  /** Not a prop. The rows are `items`: `<ConversationList items={conversations}>`. */
  conversations?: { 'Use items={conversations}': never };
  /** Not a prop. Headers are `sections`, and a row names its own in `section`: `<ConversationList sections={sections} items={rows}>`. */
  groups?: { 'Use sections={sections}, and section on each item': never };
}

/** Props for {@link ConversationList}: its own props and the `<div>` attributes it passes through. */
export type ConversationListProps = Omit<HTMLAttributes<HTMLDivElement>, keyof ConversationListOwnProps> & ConversationListOwnProps;

const densities = ["comfortable", "compact"] as const;
const quiet = "text-[color-mix(in_oklab,var(--muted-foreground)_80%,var(--foreground))]";

// A row highlights while pressed instead of scaling, as Item's linked row does, and is a
// full touch target on a coarse pointer. The focus outline sits inside the row, so a list
// in a scrolling pane never clips it. Forced colours rule each row's bottom edge, with no box
// around the list or the row, so a container the app draws is never doubled. A hovered row takes
// a quiet fill and no edge, so hover, the open row's fill and the focus ring stay three looks apart.
const controlClass =
  "press relative box-border flex w-full min-w-0 cursor-pointer items-center rounded-(--ouro-row-radius,var(--radius-ouro-md)) border-0 bg-transparent px-3 forced-colors:border-b forced-colors:border-solid " +
  "text-start text-foreground select-none touch-manipulation [-webkit-tap-highlight-color:transparent] " +
  "outline-ring -outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid pointer-coarse:min-h-ouro-11 pointer-fine:group-hover/row:bg-[color:var(--ouro-row-hover,color-mix(in_oklab,var(--muted)_60%,var(--background)))] forced-colors:pointer-fine:group-hover/row:border forced-colors:pointer-fine:group-hover/row:border-solid forced-colors:pointer-fine:group-hover/row:border-[Highlight] active:bg-[color:var(--ouro-row-pressed,var(--muted))] pointer-fine:hover:active:bg-[color:var(--ouro-row-pressed,var(--muted))]";
// A row opens and closes at once (`press` eases no colour): the open row is drawn in its accent on the first frame after
// it becomes current, and the row that closes drops it on that frame. Forced colours show the open row
// with the system's selected-item look (Highlight, with HighlightText for its text) rather than a plain border.
const rowClass =
  "gap-3 aria-[current=true]:bg-[color:var(--ouro-row-selected,color-mix(in_oklab,var(--accent)_94%,var(--foreground)))] aria-[current=true]:text-accent-foreground " +
  "data-[drop=into]:bg-[color:var(--ouro-row-selected,color-mix(in_oklab,var(--accent)_94%,var(--foreground)))] data-[drop=into]:text-accent-foreground " +
  "forced-colors:aria-[current=true]:forced-color-adjust-none forced-colors:aria-[current=true]:bg-[Highlight] forced-colors:aria-[current=true]:text-[HighlightText]";
// Under more contrast a hovered row and header also draw the theme's hover edge; the open row does not (#3477).
const hoverEdge = "contrast-more:pointer-fine:group-hover/row:shadow-(--ouro-row-hover-shadow,0_0_0_1px_var(--border))";
// The open row keeps its highlight under the pointer and while pressed: the plain rows' muted
// hover would make it look closed (#3477). These replace controlClass's hover and press colours,
// so the open row is marked by its selected fill alone.
const currentClass =
  "pointer-fine:group-hover/row:bg-[color:var(--ouro-row-selected-hover,color-mix(in_oklab,var(--accent)_86%,var(--foreground)))] active:bg-[color:var(--ouro-row-selected-pressed,color-mix(in_oklab,var(--accent)_75%,var(--foreground)))] pointer-fine:hover:active:bg-[color:var(--ouro-row-selected-pressed,color-mix(in_oklab,var(--accent)_75%,var(--foreground)))]";
// A section header is lit as the place a dragged row would land: the open row's fill and a ring, and its rows the fill,
// where a dragged section shows a line between headers instead.
const headerClass =
  "gap-1.5 py-1.5 text-sm data-[drop=into]:bg-[color:var(--ouro-row-selected,color-mix(in_oklab,var(--accent)_94%,var(--foreground)))] data-[drop=into]:text-accent-foreground data-[drop=into]:outline-2 data-[drop=into]:outline-solid";
// A dragged header or row is lifted off the list, as Reorderable lifts a row.
const liftedClass = "data-dragging:z-10 data-dragging:rounded-ouro-lg data-dragging:bg-background data-dragging:shadow-(--shadow-lg)";
const listClass = "m-0 flex list-none flex-col p-0";
// The gaps are inline: --conversation-list-gap is set on the list's root by `spacing`, and an inline value adds no class to an app's CSS.
const listGap: CSSProperties = { gap: "var(--conversation-list-gap)" };

const moves: Readonly<Record<string, (index: number, last: number) => number>> = {
  ArrowDown: (index, last) => Math.min(index + 1, last),
  ArrowUp: (index) => Math.max(index - 1, 0),
  Home: () => 0,
  End: (_index, last) => last,
};

const shown = (node: ReactNode): boolean => node !== undefined && node !== null && node !== false;
const hasActions = (item: { actions?: ReactNode }) => shown(item.actions);

// A row's quick actions float in a raised bar at its end, as a message's action bar does, shown while a mouse rests on
// the row, keyboard focus is on it or among them, and while a menu of theirs is open: the row says which in one variable
// the bar and the marks under it read. A mouse fades it in; keyboard focus shows it at once, as it does a message's bar.
// Opacity alone moves, so reduced motion keeps it. To a finger the hidden bar lets
// a tap through to the row, so a tap never lands on an action no one sees; a mouse over the bar is over the row, which
// shows it.
const withActionsClass = "pointer-fine:hover:[--ouro-row-actions:1] has-focus-visible:[--ouro-row-actions:1] has-aria-expanded:[--ouro-row-actions:1]";
const actionsClass =
  "absolute end-3 flex -translate-y-1/2 items-center gap-1 rounded-ouro-lg bg-popover p-0.5 text-popover-foreground ring-1 ring-border/60 shadow-(--shadow-sm) forced-colors:border forced-colors:border-solid " +
  "[opacity:var(--ouro-row-actions,0)] transition-opacity duration-(--ouro-duration-fast) ease-[ease] group-has-focus-visible/row:transition-none pointer-coarse:not-focus-within:pointer-events-none";
// The time and the row's other end marks fade under the bar as it shows, so nothing peeks past it and nothing moves.
const underActions = "[opacity:calc(1-var(--ouro-row-actions,0))] transition-opacity duration-(--ouro-duration-fast) ease-[ease] group-has-focus-visible/row:transition-none";
// What can take focus among the actions an app passes: the list keeps them out of the Tab order.
const focusable = "a[href], button, input, select, textarea, [contenteditable], [tabindex]";
// What a row's arrow keys reach after it: its actions, then its more button, as they are drawn now (a pointer leaves one
// of a row's two more buttons out of the layout).
const trailingControls = `[data-ouro-conversation-actions] :is(${focusable}), [data-ouro-control="conversation-list"][data-ouro-part="more"]`;
const trailing = (slot: Element) => [...slot.querySelectorAll<HTMLElement>(trailingControls)].filter((control) => !(control as HTMLButtonElement).disabled && control.getClientRects().length > 0);

// Where focus goes for a control that may have left the list: the control itself while it is drawn (a row moved to another
// section is drawn anew there), else the one now in its place, or the one before it at the end, else the list's first
// control when every row it was among has gone. Undefined only when the list is empty, and its empty message shows.
function landing(key: string, before: readonly string[], now: readonly string[]): string | undefined {
  const at = before.indexOf(key);
  return [key, ...before.slice(at + 1), ...before.slice(0, Math.max(at, 0)).reverse()].find((candidate) => now.includes(candidate)) ?? now[0];
}

// Left and Right step through a row's trailing controls, Home and End jump to the first and last, and Left from the first
// or Escape goes back to the row. A key from anything else, such as a menu an action opened, passes by.
function onTrailingKey(event: KeyboardEvent<HTMLElement>) {
  if (event.defaultPrevented) return;
  const slot = event.currentTarget.closest("li")!;
  const controls = trailing(slot);
  const at = controls.indexOf(event.target as HTMLElement);
  if (at < 0) return;
  const to = ({ ArrowLeft: at - 1, ArrowRight: Math.min(at + 1, controls.length - 1), Home: 0, End: controls.length - 1, Escape: -1 } as Record<string, number>)[event.key];
  if (to === undefined) return;
  event.preventDefault();
  (to < 0 ? slot.querySelector<HTMLElement>('[data-ouro-control="conversation-list"][data-ouro-part="row"]')! : controls[to]!).focus();
}

/** The bar a row's `actions` float in. */
function RowActions({ label, top, children }: { label: string; top: string; children: ReactNode }): JSX.Element {
  const bar = useRef<HTMLDivElement>(null);
  // The list is one Tab stop, and the arrow keys reach a row's actions from it, so none of them is a Tab stop of its own.
  useLayoutEffect(() => {
    for (const control of bar.current!.querySelectorAll<HTMLElement>(focusable)) control.tabIndex = -1;
  });
  return (
    <div ref={bar} role="toolbar" aria-label={label} data-slot="conversation-list-actions" data-ouro-conversation-actions="" onKeyDown={onTrailingKey} style={{ top }} className={actionsClass}>
      {children}
    </div>
  );
}

// Above this many conversations the list renders only the rows near the view, so a long list costs what a screenful does.
const windowAbove = 20;
// How far past the view's top and bottom edges rows still render, in pixels, so a scroll shows rows already drawn.
const overscan = 320;

// How much of the list renders before the view is known, as in server HTML, in pixels.
const firstView = 1000;
// Stryker disable next-line ArrowFunction: the window's height is read once and never subscribed to, so an empty unsubscribe changes nothing a test can see.
const subscribeNothing = () => () => {};
const firstViewNow = () => firstView;
// The window's height bounds the list's: the visual viewport's. Chromium answers it without laying the page out (`innerHeight` makes it).
// Stryker disable next-line OptionalChaining: every browser tests run in has a visual viewport, so the fallback to innerHeight is unreachable there.
const windowHeightNow = () => Math.max(1, Math.min(firstView, Math.ceil(window.visualViewport?.height ?? /* istanbul ignore next @preserve -- every browser tests run in has a visual viewport */ innerHeight)));
// WebKit lays the page out to answer a visual viewport read, and React reads the snapshot on every render, so the height is kept
// until the viewport resizes. Adding the same listener again adds nothing.
let keptHeight: number | undefined;
const dropHeight = () => void (keptHeight = undefined);
const keptWindowHeight = () => {
  if (keptHeight === undefined) {
    (window.visualViewport ?? /* istanbul ignore next @preserve -- every browser tests run in has a visual viewport */ window).addEventListener("resize", dropHeight);
    keptHeight = windowHeightNow();
  }
  return keptHeight;
};
// A row's height before any is measured, with the gap before it, by density; a header's too, until one is measured.
const estimates: Readonly<Record<ConversationListDensity, number>> = { comfortable: 64, compact: 40 };
// A header's height on the first frame, at most: headers are shorter than a row, and guessing them as tall would leave the view's bottom unfilled.
const headerHeight = 32;
const noHeights: ReadonlyMap<string, number> = new Map();
// The default for sections: one array, so the rows are put in order again only when they or their sections change.
const noSections: readonly ConversationListSection[] = [];

// What a windowed list's last render laid out, for the scroll, resize and measuring that follow it.
interface Laid {
  keys: readonly string[];
  offsets: readonly number[];
  total: number;
  range: readonly [number, number];
  heights: ReadonlyMap<string, number>;
}
const kindOf = (key: string) => (key.startsWith("section:") ? "section" : "row");

// Where each control's slot starts in a windowed list, and the list's height. A slot not measured yet takes the average
// height of the measured slots of its kind, leaving out the first slot, which has no gap before it; before any is
// measured, it takes the estimate.
function place(keys: readonly string[], heights: ReadonlyMap<string, number>, estimate: number, headerEstimate: number) {
  const known = { row: { sum: 0, count: 0 }, section: { sum: 0, count: 0 } };
  keys.forEach((key, index) => {
    const height = heights.get(key);
    if (height === undefined || index === 0) return;
    known[kindOf(key)].sum += height;
    known[kindOf(key)].count++;
  });
  const offsets: number[] = [];
  let total = 0;
  for (const key of keys) {
    offsets.push(total);
    const { sum, count } = known[kindOf(key)];
    total += heights.get(key) ?? (count ? Math.round(sum / count) : kindOf(key) === "section" ? headerEstimate : estimate);
  }
  return { offsets, total };
}

// Whether a section shows its rows: as the app says, else as the person left it, else as it starts.
function openOf(section: ConversationListSection, opened: Readonly<Record<string, boolean>>): boolean {
  return section.open ?? opened[section.id] ?? section.defaultOpen ?? true;
}

// Scrolls a control into view: as little as it takes, or to the middle of the view.
function reveal(controls: ReadonlyMap<string, HTMLElement>, key: string, block: "nearest" | "center") {
  // Stryker disable next-line OptionalChaining: the rows revealed are kept rendered (the open row, the row with focus, the row the keyboard reached); this only guards a crash.
  controls.get(key)?.scrollIntoView({ block });
}

/** A chevron that points at the rows when the section is open, and along the header when it is closed. */
function Chevron({ open }: { open: boolean }): JSX.Element {
  return (
    <svg aria-hidden="true" data-slot="conversation-list-section-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={cn("size-ouro-4 shrink-0", quiet, !open && "rtl:-scale-x-100")}>
      <path d={open ? "M4 6l4 4 4-4" : "M6 4l4 4-4 4"} />
    </svg>
  );
}

export interface ConversationListSectionHeaderProps {
  /** The header's words: "Skimming", "Quiet". They also name the section for screen readers. */
  title: ReactNode;
  /** A quieter line after the title: a count, or what the section holds. */
  note?: ReactNode;
  /** Whether the section below shows its content. */
  open: boolean;
  /** Called with whether the section is now open, when the header is pressed. */
  onOpenChange: (open: boolean) => void;
  /** The `id` of the content the header opens and closes. */
  controls?: string | undefined;
}

/**
 * A section header drawn as ConversationList's own, for a section whose content is not rows: it has the size, weight,
 * indent and press of the headers inside the list, so the list's headers match. It opens and closes what
 * follows it; the app draws that content and keeps the state.
 *
 * Use ConversationList's own `sections` instead when its rows are the content.
 * @group Chat
 * @example
 * <ConversationListSectionHeader title="Skimming" note="3 teams" open={open} onOpenChange={setOpen} />
 */
export function ConversationListSectionHeader({ title, note, open, onOpenChange, controls }: ConversationListSectionHeaderProps): JSX.Element {
  return (
    <button
      type="button"
      data-slot="conversation-list-section-toggle"
      data-ouro-control="conversation-list"
      data-ouro-part="section"
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      onClick={() => onOpenChange(!open)}
      onKeyDown={(event) => {
        if ((event.key === "ArrowRight" && !open) || (event.key === "ArrowLeft" && open)) {
          event.preventDefault();
          onOpenChange(!open);
        }
      }}
      className={cn(controlClass, hoverEdge, headerClass)}
    >
      <Chevron open={open} />
      <span data-slot="conversation-list-section-title" data-ouro-conversation-section-title="" className="min-w-0 truncate font-semibold">
        {title}
      </span>
      {shown(note) && (
        <span data-slot="conversation-list-section-note" data-ouro-conversation-section-note="" className={cn("min-w-0 max-w-max flex-[1_1_0%] truncate text-xs", quiet)}>
          {note}
        </span>
      )}
    </button>
  );
}

type RowProps = {
  item: ConversationListItem;
  rowKey: string;
  density: ConversationListDensity;
  unreadLabel: string;
  draftLabel: string;
  /** Who is in a group chat, as screen readers hear it after the title: a string, so an inline `membersLabel` keeps rows memoized. */
  membersText: string | undefined;
  selected: boolean;
  tabStop: boolean;
  windowed: boolean;
  minHeight: number | undefined;
  top: number | undefined;
  paddingTop: string | undefined;
  slotClass?: string | undefined;
  position: number;
  count: number;
  register: (key: string, node: HTMLButtonElement | null) => void;
  onPick: (id: string, event: MouseEvent<HTMLButtonElement>) => void;
  onKey: (event: KeyboardEvent<HTMLButtonElement>, key: string) => void;
  onActive: (key: string) => void;
  moreLabel: string;
  actionsLabel: string;
  onMore: (key: string, anchor: HTMLElement) => void;
  onLeave: (key: string, slot: HTMLLIElement) => void;
  /** Starts the row's drag onto a section, when the list has `onItemMove`. */
  onGrab: ((event: PointerEvent<HTMLButtonElement>) => void) | undefined;
};

// A row renders again only when its own conversation, place or state changes, so opening another conversation renders
// the row that closes and the row that opens, not the list.
const Row = memo(function Row({ item, rowKey: key, density, unreadLabel, draftLabel, membersText, selected, tabStop, windowed, minHeight, top, paddingTop, slotClass, position, count, register, onPick, onKey, onActive, moreLabel, actionsLabel, onMore, onLeave, onGrab }: RowProps): JSX.Element {
  // An avatar the app passes in (an object, not Avatar's own initials) can carry its own accessible name
  // (a presence dot's words); aria-labelledby reads the title and the rest of the row first, the avatar last,
  // whatever order the DOM draws them in for the visual layout.
  const contentId = useId();
  const avatarId = useId();
  // `avatar`'s type (string | ReactElement | false | undefined) means an object is always a ReactElement: `false`
  // is never typeof "object", so checking it separately here would be redundant.
  const avatarIsElement = typeof item.avatar === "object";
  const drafted = shown(item.draft);
  const previewTitle = drafted ? (typeof item.draft === "string" ? `${draftLabel} ${item.draft}` : undefined) : typeof item.preview === "string" ? item.preview : undefined;
  const withPreview = density === "comfortable" && (drafted || shown(item.preview));
  // The mark and the unread dot end the last line: the preview's, else the context's, else the subtitle's, else the title's.
  const withContext = shown(item.context);
  const endsTitle = !withPreview && !withContext && !item.subtitle;
  const endsSubtitle = !withPreview && !withContext && !!item.subtitle;
  const hasMark = shown(item.mark);
  const hasTime = shown(item.time);
  // An activity row's context line is what happened; the time reads after it, not between the title and it, so
  // the time moves to the row's last line along with the mark and the unread dot, instead of the title's.
  const timeOnLastLine = withContext && hasTime && !item.timeOnTitle;
  const withActions = hasActions(item);
  const fade = withActions && underActions;
  const name = item.name ?? (item.title as string);
  const leave = useCallback(
    // React 19 calls the cleanup a ref returns where it would pass null, so the slot is always the row's.
    (slot: HTMLLIElement | null) => () => onLeave(key, slot!),
    // Stryker disable next-line ArrayDeclaration: a row's key is its id, which also keys the row, and onLeave never changes, so the callback is the same either way.
    [key, onLeave],
  );
  const time = hasTime && (
    <span
      data-slot="conversation-list-time"
      data-ouro-conversation-time=""
      className={cn(
        "shrink-0 text-xs tabular-nums transition-opacity duration-(--ouro-duration-fast) ease-[ease] group-has-focus-visible/row:transition-none",
        hasMenu(item) && !withActions && !timeOnLastLine && "pointer-fine:group-hover/row:opacity-0 pointer-fine:group-focus-within/row:opacity-0",
        fade,
        quiet,
      )}
    >
      {item.time}
    </span>
  );
  const statusShown = shown(item.status);
  const status = (
    <EndSlot show={statusShown}>
      <span data-slot="conversation-list-status" data-ouro-conversation-status="" className={cn("flex shrink-0 items-center [&_svg]:size-ouro-4", fade, quiet)}>
        {item.status}
      </span>
    </EndSlot>
  );
  const end = (
    <>
      {timeOnLastLine && status}
      {timeOnLastLine && time}
      <EndSlot show={hasMark}>
        {/* As tall as the line, so a badge that is a little taller leaves the row the height of the others. */}
        <span data-slot="conversation-list-mark" data-ouro-conversation-mark="" className={cn("flex h-ouro-5 shrink-0 items-center text-xs", fade, quiet)}>
          {item.mark}
        </span>
      </EndSlot>
      {hasMark ? (
        // A mark takes the dot's place: only words for screen readers, out of the line's flow.
        item.unread && <UnreadDot data-ouro-conversation-unread="" label={unreadLabel} dot={false} />
      ) : (
        <EndSlot show={!!item.unread}>
          <UnreadDot data-ouro-conversation-unread="" label={unreadLabel} className={fade || undefined} />
        </EndSlot>
      )}
    </>
  );
  return (
    <li
      data-slot="conversation-list-item"
      ref={leave}
      // Focus on the row or among its actions keeps the row the list's Tab stop, and keeps it drawn in a long list.
      onFocus={() => onActive(key)}
      {...(windowed && { style: { top, paddingTop }, "aria-posinset": position, "aria-setsize": count })}
      className={cn("group/row relative m-0 p-0", withActions && withActionsClass, onGrab && liftedClass, windowed && slotClass)}
    >
      <button
        ref={(node) => register(key, node)}
        type="button"
        data-slot="conversation-list-row"
        data-ouro-control="conversation-list"
        data-ouro-part="row"
        data-chat-id={item.id}
        style={minHeight === undefined ? undefined : { minHeight: `calc(var(--spacing) * ${minHeight / 4})` }}
        tabIndex={tabStop ? 0 : -1}
        aria-current={selected ? "true" : undefined}
        onClick={(event) => onPick(item.id, event)}
        onKeyDown={(event) => onKey(event, key)}
        onPointerDown={onGrab}
        // A row with a menu opens it on a long press, in place of the phone's own callout.
        className={cn(controlClass, rowClass, selected ? currentClass : hoverEdge, density === "compact" ? "py-1.5" : "py-2", hasMenu(item) && "[-webkit-touch-callout:none]")}
        aria-labelledby={avatarIsElement ? `${contentId} ${avatarId}` : undefined}
      >
        {item.avatar === false ? null : typeof item.avatar === "object" ? (
          <span id={avatarId} data-slot="conversation-list-avatar" data-ouro-conversation-avatar="" className="flex shrink-0">
            {item.avatar}
          </span>
        ) : (
          <Avatar name={item.name ?? (item.title as string)} src={item.avatar} members={item.members} alt="" size={density === "compact" ? "xs" : "sm"} />
        )}
        <span id={contentId} data-slot="conversation-list-content" className="flex min-w-0 flex-1 flex-col" style={{ gap: "var(--conversation-list-line-gap)" }}>
          <span data-slot="conversation-list-top" className="flex min-w-0 items-center gap-2">
            <span data-slot="conversation-list-heading" className="flex min-w-0 flex-1 items-center gap-1.5">
              <span data-slot="conversation-list-title" data-ouro-conversation-title="" className={cn("min-w-0 truncate text-base pointer-fine:text-sm", item.unread ? "font-semibold" : "font-normal")}>
                {item.name === undefined ? (
                  item.title
                ) : (
                  <>
                    <span aria-hidden="true">{item.title}</span>
                    <span data-slot="conversation-list-title-label" className="sr-only">{item.name}</span>
                  </>
                )}
                {membersText !== undefined && <span data-slot="conversation-list-members" className="sr-only">, {membersText}</span>}
              </span>
              {item.nameTag && (
                <span data-slot="conversation-list-name-tag" data-ouro-conversation-name-tag="" className={cn("shrink-0 text-sm pointer-fine:text-xs", quiet)}>
                  <span data-slot="conversation-list-name-tag-separator" className="sr-only">, </span>
                  {item.nameTag}
                </span>
              )}
              {shown(item.where) && (
                // One line tall: the where wraps past the empty first item when it does not fit, and the wrapped line is clipped.
                <span data-slot="conversation-list-where" data-ouro-conversation-where="" className={cn("flex h-lh min-w-0 max-w-max flex-[1_1_0%] flex-wrap overflow-hidden text-sm pointer-fine:text-xs", quiet)}>
                  <span data-slot="conversation-list-where-strut" className="h-lh w-0" />
                  {/* The dot is a drawn circle, not a glyph, so the row's visible text is its name's: axe's label-content-name-mismatch reads a text dot as a label the name lacks. */}
                  <span data-slot="conversation-list-where-text" className="whitespace-nowrap">
                    <span aria-hidden="true" data-slot="conversation-list-where-dot" className="me-1 inline-block h-ouro-0_5 w-ouro-0_5 rounded-full bg-current align-middle forced-colors:bg-[CanvasText]" />
                    <span data-slot="conversation-list-where-space" className="sr-only">{" "}</span>
                    {item.where}
                  </span>
                </span>
              )}
              {item.badges}
            </span>
            {(((hasTime || statusShown) && !timeOnLastLine) || (endsTitle && (hasMark || item.unread)) || hasMenu(item)) && (
              // The time and what ends the title fade as one under the more button, which takes their place on a fine pointer
              // and sits beside them on a coarse one. The slot is reserved either way, so the row never changes size.
              <span
                data-slot="conversation-list-trailing"
                className={cn(
                  "flex shrink-0 items-center gap-2",
                  hasMenu(item) && "pointer-fine:min-w-ouro-7 pointer-fine:justify-end pointer-coarse:me-ouro-9 [&>:not([data-ouro-conversation-time])]:order-first",
                )}
              >
                {!timeOnLastLine && status}
                {!timeOnLastLine && time}
                {endsTitle && end}
              </span>
            )}
          </span>
          {item.subtitle && (
            <span data-slot="conversation-list-subtitle-line" className="flex min-w-0 items-center gap-2">
              <span data-slot="conversation-list-subtitle" data-ouro-conversation-subtitle="" className={cn("min-w-0 flex-1 truncate text-xs", quiet)}>
                {item.subtitle}
              </span>
              {endsSubtitle && end}
            </span>
          )}
          {withContext && (
            <span data-slot="conversation-list-context-line" className="flex min-w-0 items-center gap-2">
              <span data-slot="conversation-list-context" data-ouro-conversation-context="" className="min-w-0 flex-1 truncate text-sm text-foreground">
                {item.context}
              </span>
              {!withPreview && end}
            </span>
          )}
          {withPreview && (
            <span data-slot="conversation-list-preview-line" className="flex min-w-0 items-center gap-2">
              <span data-slot="conversation-list-preview" data-ouro-conversation-preview="" title={previewTitle} className={cn("min-w-0 flex-1 truncate text-sm", item.unread ? "text-foreground" : quiet)}>
                {drafted ? (
                  <>
                    <span data-slot="conversation-list-draft" data-ouro-conversation-draft="" className="font-medium text-[color-mix(in_oklab,var(--destructive)_80%,var(--foreground))]">
                      {draftLabel}
                    </span>{" "}
                    {item.draft}
                  </>
                ) : (
                  item.preview
                )}
              </span>
              {end}
            </span>
          )}
        </span>
      </button>
      {withActions && (
        // Centred on the row: the slot's padding is the gap above the row in a long list.
        <RowActions label={`${actionsLabel} ${name}`} top={paddingTop === undefined ? "50%" : `calc(50% + (${paddingTop}) / 2)`}>
          {item.actions}
          {hasMenu(item) && <MoreButton rowKey={key} name={name} moreLabel={moreLabel} onMore={onMore} inBar />}
        </RowActions>
      )}
      {/* A row with actions shows the more button at the end of their bar to a mouse, and this one to a finger. */}
      {hasMenu(item) && <MoreButton rowKey={key} name={name} moreLabel={moreLabel} onMore={onMore} className={withActions ? "top-2 pointer-fine:hidden" : "top-2"} onKeyDown={withActions ? onTrailingKey : undefined} />}
    </li>
  );
});

/** The "…" button beside a row or a section header, which opens its menu; `inBar`, it ends the bar of a row's actions. */
function MoreButton({ rowKey, name, moreLabel, onMore, className, inBar = false, onKeyDown }: { rowKey: string; name: string; moreLabel: string; onMore: (key: string, anchor: HTMLElement) => void; className?: string; inBar?: boolean; onKeyDown?: ((event: KeyboardEvent<HTMLElement>) => void) | undefined }): JSX.Element {
  return (
    <button
      type="button"
      tabIndex={-1}
      data-slot="conversation-list-more"
      data-ouro-control="conversation-list"
      data-ouro-part="more"
      onClick={(event) => onMore(rowKey, event.currentTarget)}
      // In the bar, the bar's own keys step to it and away from it.
      onKeyDown={
        inBar
          ? undefined
          : (onKeyDown ??
            ((event) => {
              if (event.key === "ArrowLeft" || event.key === "Escape") {
                event.preventDefault();
                (event.currentTarget.previousElementSibling as HTMLElement).focus();
              }
            }))
      }
      className={cn(
        "press box-border flex cursor-pointer items-center justify-center rounded-(--ouro-row-radius,var(--radius-ouro-md)) border-0 bg-transparent p-0 text-base leading-none text-foreground",
        "touch-manipulation [-webkit-tap-highlight-color:transparent] outline-ring outline-offset-0 focus-visible:outline-2 focus-visible:outline-solid",
        // In the bar it is as big as the actions' small buttons, and shows with them; a finger has the row's own.
        inBar
          ? "relative size-ouro-9 shrink-0 sm:size-ouro-8 pointer-coarse:hidden"
          : // Shown by the row's hover or focus-within on a fine pointer, where the more button floats
            // free of the row: forced colours give it its own edge there only (#2489), matching a plain
            // button's own "borderless until hover or focus" look.
            "absolute end-3 h-ouro-5 w-ouro-7 transition-opacity duration-(--ouro-duration-fast) ease-[ease] group-has-focus-visible/row:transition-none pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100 pointer-fine:group-focus-within/row:opacity-100 forced-colors:pointer-fine:group-hover/row:border forced-colors:pointer-fine:group-hover/row:border-solid forced-colors:pointer-fine:group-focus-within/row:border forced-colors:pointer-fine:group-focus-within/row:border-solid",
        "pointer-fine:hover:bg-[color:var(--ouro-row-pressed,var(--muted))] active:bg-[color:var(--ouro-row-pressed,var(--muted))]",
        className,
      )}
    >
      <TouchTarget fine />
      {/* Three dots drawn about the button's middle: a typed "…" would rest on the text's baseline, low in the button. */}
      <svg data-slot="conversation-list-more-icon" aria-hidden="true" viewBox="0 0 16 16" className="size-ouro-4" fill="currentColor">
        <circle cx="3" cy="8" r="1.25" />
        <circle cx="8" cy="8" r="1.25" />
        <circle cx="13" cy="8" r="1.25" />
      </svg>
      <span data-slot="conversation-list-more-label" className="sr-only">
        {moreLabel} {name}
      </span>
    </button>
  );
}

/**
 * A list of conversations to choose from: each row shows the avatar, the title, when the
 * latest message arrived and a line of it, and marks unread conversations with a bold title
 * and a dot. The open conversation's row is highlighted, under the pointer too, and marked
 * `aria-current`. The list
 * is a single stop for the Tab key, which lands on the open conversation; Up and Down arrows
 * move between rows, Home and End jump to the first and last, and Enter, Space or a click
 * calls `onSelect`. Rows can group under `sections`, whose headers open and close them.
 * A list of more than 20 conversations renders only the rows near the view, and the Tab stop and the open row,
 * each placed where it would be in the whole list and measured as it renders, so a long list costs about what a
 * screenful does. The arrow keys, Home and End still reach every row, and the open conversation's row scrolls
 * into view. A long list's other rows are not in the page, so code that reads the rows from the page, and the
 * browser's find in page, see only the rows rendered: read `items` instead.
 *
 * Use `ItemGroup` instead for a static list with nothing open, and `Tabs` for a handful of
 * views that switch in place.
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/conversation-list
 *
 * @example
 * <ConversationList label="Conversations" items={conversations} selectedId={openId} onSelect={setOpenId} />
 * <ConversationList label="Chats" sections={[{ id: "pinned", title: "Pinned" }]} items={[{ id: "ana", title: "Ana Lind", section: "pinned" }]} onSelect={open} />
 * @claim "A list of conversations to choose" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > is a named list of buttons, one per conversation, in order)
 * @claim "A list of conversations to choose" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > shows unread conversations with a bold title, a dot and a spoken label)
 * @claim "The open conversation's row is" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > marks the open conversation current and highlights it)
 * @claim "The open conversation's row is" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > keeps the open conversation distinct under the pointer)
 * @claim "is a single stop for the" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > is one Tab stop, which lands on the open conversation)
 * @claim "is a single stop for the" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > moves focus with the arrow keys, Home and End)
 * @claim "A list of more than 20" registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::ConversationList windowing > keeps a list of 20 conversations whole, as a short list always was)
 * @claim "A list of more than 20" registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::ConversationList windowing > renders only the rows near the view of a long list, in a list as tall as all of them)
 * @claim "A list of more than 20" registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::ConversationList windowing > renders the rows a scroll reaches, in order, and drops the rows it leaves)
 * @claim "The arrow keys, Home and End still reach every row" registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::ConversationList windowing > moves focus to the last row with End and back with Home, rendering and showing the row it reaches)
 * @claim "The arrow keys, Home and End still reach every row" registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::ConversationList windowing > walks down past the rows first rendered with the Down arrow, scrolling only as far as the row with focus needs)
 * @claim "A long list's other rows are not in the page" registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::ConversationList windowing > renders only the rows near the view of a long list, in a list as tall as all of them)
 * @claim "the open conversation's row scrolls" registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::ConversationList windowing > renders the open conversation far down the list and scrolls it into view, and again when another opens)
 * @claim "Rows can group under" registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList sections > groups rows under headers that open and close them)
 */
export function ConversationList(props: ConversationListProps): JSX.Element {
  const {
    label,
    items,
    sections = noSections,
    onSectionOpenChange,
    onSectionsReorder,
    onItemMove,
    outsideDrops = false,
    reorderLabel = "Move section",
    reorderMessages,
    itemMovedMessage = "{label} moved to {section}.",
    selectedId,
    revealSelection = true,
    onSelect,
    empty = "Nothing here yet",
    density: densityProp = "comfortable",
    lines,
    // Stryker disable next-line StringLiteral: only "tight" changes anything, so any other default draws the same.
    spacing = "roomy",
    firstViewHeight,
    estimatedRowHeight,
    unreadLabel = "Unread",
    draftLabel = "Draft:",
    moreLabel = "More options for",
    actionsLabel = "Actions for",
    membersLabel = groupChatWith,
    className,
    // Guard props (hint types), dropped here so they never reach the DOM.
    value,
    selected,
    onValueChange,
    conversations,
    groups,
    ...rest
  } = props;
  const density: ConversationListDensity = (densities as readonly string[]).includes(densityProp) ? (densityProp as ConversationListDensity) : "comfortable";
  const tight = spacing === "tight";
  const rowHeights = tight ? CONVERSATION_ROW_HEIGHT_TIGHT : CONVERSATION_ROW_HEIGHT;
  // A height under one pixel, or none, is no estimate.
  const givenEstimate = estimatedRowHeight ?? 0;
  const rowEstimate = givenEstimate >= 1 ? givenEstimate : lines && density === "comfortable" ? rowHeights[lines] + (tight ? 2 : 0) : estimates[density];
  const listRef = useRef<HTMLUListElement>(null);
  // The empty message, which takes focus when the last row goes while it holds it.
  const emptyRef = useRef<HTMLParagraphElement>(null);
  const baseId = useId();
  // The control that has focus, while focus is in the list: it keeps the list's one Tab stop.
  // Stryker disable next-line StringLiteral: no control's key is this string, which is all "nothing has focus" needs.
  const [active, setActive] = useState("");
  const [opened, setOpened] = useState<Readonly<Record<string, boolean>>>({});
  // A long list renders only the rows near the view, and those it must keep: the Tab stop, the open row and the row
  // the keyboard is moving to. Each sits at its place in a list as tall as all of them, measured as they render.
  const windowed = items.length > windowAbove;
  const [measured, setMeasured] = useState<{ density: ConversationListDensity; heights: ReadonlyMap<string, number> } | null>(null);
  const [range, setRange] = useState<readonly [number, number] | null>(null);
  const [reach, setReach] = useState<string | null>(null);
  // Server HTML and a hydrating client use `firstView`; a client-only mount sizes the first frame from the window, with no layout read and no second render.
  const windowHeight = useSyncExternalStore(subscribeNothing, keptWindowHeight, firstViewNow);
  const firstHeight = firstViewHeight === undefined ? windowHeight : Math.max(1, firstViewHeight);
  const controls = useRef(new Map<string, HTMLButtonElement>());
  const latest = useRef<Laid | null>(null);
  const clips = useRef<HTMLElement[] | null>(null);
  // The boxes around the list that clip it, as the first observer callback found them. They are the list's ancestors, which
  // stay while it is mounted, so a list hidden and shown again (an <Activity> revealed) reads no style to find them again.
  const boxes = useRef<{ clips: HTMLElement[]; scroller: Element | null } | null>(null);
  const scroller = useRef<Element | null>(null);
  // Whether the list has been scrolled since it mounted.
  const scrolled = useRef(false);
  const seenTop = useRef(0);
  // Where the view's top was in the list when the pane's scroll was seenTop, so a commit reads no layout to find it.
  const seenView = useRef(0);
  const viewSize = useRef("");
  const selectionFrame = useRef(0);
  // What every render, scroll and resize runs, from the latest render; set before any scroll or resize can call it.
  const sync = useRef<((fromScroll?: boolean) => void) | null>(null);
  // Stryker disable next-line ArrowFunction,ArrayDeclaration,CallExpression: the cleanup only stops a late frame reading a gone list; no test can observe it.
  useLayoutEffect(() => () => cancelAnimationFrame(selectionFrame.current), []);
  // What the last sync ran for, and the observer that reports a row's change of size once the page is laid out.
  const synced = useRef<{ inputs: string; places: string; heights: ReadonlyMap<string, number> } | null>(null);
  const rows = useRef<ResizeObserver | null>(null);
  // Observing a slot again drops its observation and reports every slot afresh, so each is observed once per observer.
  const watched = useRef(new WeakSet<Element>());
  const revealed = useRef<string | null>(null);
  // Whether the open row changed since the last sync, which then checks it is in view.
  const opening = useRef(false);
  const focusNext = useRef<string | null>(null);
  // The row to keep in view while the heights around it settle, and where in the view.
  const keepInView = useRef<{ key: string; block: "nearest" | "center" } | null>(null);
  const known = useMemo(() => new Set<string | undefined>(sections.map((section) => section.id)), [sections]);
  const stray = process.env.NODE_ENV !== "production" ? items.find((item) => item.section !== undefined && !known.has(item.section)) : /* istanbul ignore next @preserve -- production only */ undefined;
  const grouped = process.env.NODE_ENV !== "production" ? items.find((item) => isValidElement(item.avatar) && (item.avatar as ReactElement).type === AvatarGroup) : /* istanbul ignore next @preserve -- production only */ undefined;
  useAppearanceClassNameCheck(
    "ConversationList",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; ConversationList takes its colors from the theme`
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "ConversationList",
    process.env.NODE_ENV !== "production"
      ? () => [
          label === undefined && ["label is missing, so screen readers cannot name the list", '<ConversationList label="Conversations" items={conversations} onSelect={open}>'],
          density !== densityProp && [`density="${String(densityProp)}" is not a density; use "comfortable" or "compact"`, '<ConversationList density="compact">'],
          (value !== undefined || selected !== undefined) && [`${value !== undefined ? "value" : "selected"} is not a prop`, "<ConversationList selectedId={openId}>"],
          onValueChange !== undefined && ["onValueChange is not a prop", "<ConversationList onSelect={(id) => open(id)}>"],
          conversations !== undefined && ["conversations is not a prop", "<ConversationList items={conversations}>"],
          groups !== undefined && ["groups is not a prop", '<ConversationList sections={[{ id: "pinned", title: "Pinned" }]} items={[{ ...row, section: "pinned" }]}>'],
          stray !== undefined && [
            `the row "${stray.id}" names section "${String(stray.section)}", which is not in sections, so it shows first`,
            `<ConversationList sections={[{ id: "${String(stray.section)}", title: "Pinned" }]}>`,
          ],
          grouped !== undefined && [
            `the row "${grouped.id}" shows an AvatarGroup, a row of faces wider than an avatar; a group chat's avatar is its members`,
            `{ id: "${grouped.id}", title: "Crew", members: [{ name: "Ana Lind", src: ana }, { name: "Ben Ito" }] }`,
          ],
          sections.some((section) => section.open !== undefined) &&
            onSectionOpenChange === undefined && ["a section's open is set without onSectionOpenChange, so its header cannot open or close it", "<ConversationList onSectionOpenChange={(id, open) => setOpen(id, open)}>"],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  const isOpen = (section: ConversationListSection) => openOf(section, opened);
  const toggle = (section: ConversationListSection, next: boolean) => {
    setOpened({ ...opened, [section.id]: next });
    onSectionOpenChange?.(section.id, next);
  };

  // The rows in the order they show: those with no section first, then each section's under its header. Worked out
  // once per change to the rows, the sections or what is open, not on every scroll's render of a long list.
  const reorderIds = useMemo(() => sections.filter((section) => section.reorderable === true).map((section) => section.id), [sections]);
  const reorderKey = JSON.stringify(reorderIds);
  // The order the person gave, kept until the app passes sections in another order.
  const [reordered, setReordered] = useState<{ key: string; ids: string[] }>();
  if (reordered && reordered.key !== reorderKey) setReordered(undefined);
  const ids = reordered?.key === reorderKey ? reordered.ids : reorderIds;
  const shownSections = useMemo(() => {
    const byId = new Map(sections.map((section) => [section.id, section]));
    let at = 0;
    // The order is always of these same sections, so each id names one.
    return sections.map((section) => (section.reorderable === true ? byId.get(ids[at++]!)! : section));
  }, [sections, ids]);
  const { loose, groupsShown, fresh } = useMemo(() => {
    const loose = items.filter((item) => !known.has(item.section));
    const groupsShown = shownSections.map((section) => ({ section, rows: items.filter((item) => item.section === section.id) })).filter((group) => group.rows.length > 0);
    const fresh = [
      ...loose.map((item) => `row:${item.id}`),
      ...groupsShown.flatMap(({ section, rows }) => [`section:${section.id}`, ...(openOf(section, opened) ? rows : []).map((item) => `row:${item.id}`)]),
    ];
    return { loose, groupsShown, fresh };
  }, [items, shownSections, known, opened]);
  // Keep the same keys array when an update leaves the order alone (a new preview), so index and place memos skip rebuilding.
  const [keys, setKeys] = useState(fresh);
  if (keys.length !== fresh.length || fresh.some((key, index) => key !== keys[index])) setKeys(fresh);
  const movable = groupsShown.filter(({ section }) => section.reorderable === true).map(({ section }) => section.id);
  const current = `row:${String(selectedId)}`;
  const tabStop = keys.includes(active) ? active : keys.includes(current) ? current : keys[0];

  const heights = measured?.density === density ? measured.heights : noHeights;
  const { offsets, total } = useMemo(() => place(keys, heights, rowEstimate, rowEstimate), [keys, heights, rowEstimate]);
  // The first frame counts its rows from the estimates alone: counting from measured heights would grow the window after the first measurement.
  const guessed = place(keys, noHeights, rowEstimate, Math.min(rowEstimate, headerHeight)).offsets;
  // Stryker disable next-line EqualityOperator: a slot that starts exactly where the first view ends may render or not, and the first layout corrects it.
  const firstRows = guessed.filter((offset) => offset < firstHeight).length;
  const [start, end] = range ?? [0, firstRows];
  const indexes = useMemo(() => new Map(keys.map((key, index) => [key, index])), [keys]);
  const kept = useMemo(() => new Set([tabStop, current, reach]), [tabStop, current, reach]);
  const rendered = (key: string) => {
    const index = indexes.get(key)!;
    if (!windowed) return true;
    return (index >= start && index < end) || kept.has(key);
  };
  // In a windowed list a control's slot is placed where it would be, with the gap before it as padding, and says
  // where it is in its list, since screen readers cannot count the rows that are not there.
  // Until the first measurement, and while the view has not moved, the slots of the first window sit in normal flow, so
  // their places are the ones the measured heights give: nothing estimated lies above a row in view.
  const flow = windowed && start === 0;
  const slot = (key: string) => {
    const index = indexes.get(key)!;
    const paddingTop = index > 0 ? (kindOf(key) === "section" ? "calc(var(--conversation-list-gap) + var(--spacing) * 2)" : "var(--conversation-list-gap)") : undefined;
    // Stryker disable next-line EqualityOperator: a kept row at index end follows the last flowed row, so flow and its absolute place agree.
    if (flow && index < end) return { className: "", style: { top: undefined, paddingTop } };
    return { className: "absolute inset-x-0", style: { top: offsets[index], paddingTop } };
  };
  const register = useCallback((key: string, node: HTMLButtonElement | null) => {
    if (node) controls.current.set(key, node);
    else controls.current.delete(key);
  },
  // Stryker disable next-line ArrayDeclaration: the callback reads only a ref, so any constant list keeps it stable.
  []);
  const controlRef = (key: string) => (node: HTMLButtonElement | null) => register(key, node);

  // The list's view, from its top: the part no scrolling box around it, or the window, clips.
  const view = () => {
    const box = listRef.current!.getBoundingClientRect();
    let top = 0;
    let bottom = innerHeight;
    for (const clip of clips.current!) {
      const edges = clip.getBoundingClientRect();
      top = Math.max(top, edges.top);
      bottom = Math.min(bottom, edges.bottom);
    }
    return { top: top - box.top, bottom: bottom - box.top };
  };
  const overscanFrame = useRef(0);
  // Renders the slots the view reaches at once, and those its overscan reaches on the next frame.
  const update = () => {
    const { offsets: at, total: height, range: was } = latest.current!;
    const { top, bottom } = view();
    // A scroll that moved the view without a scroll event reaching the list, as a focus scroll can, counts too.
    // Stryker disable next-line ConditionalExpression: the scroll event, the key path and a size change also set it.
    if (scroller.current!.scrollTop !== seenTop.current) scrolled.current = true;
    seenTop.current = scroller.current!.scrollTop;
    seenView.current = top;
    const { immediate, deferred } = planConversationWindow({ offsets: at, total: height, top, bottom, overscan, was, scrolled: scrolled.current });
    // Stryker disable next-line CallExpression: a newer plan's step runs later in the same frame and draws over one left running, and the rows each step mounts re-plan the window, so an uncancelled step shows in no test.
    cancelAnimationFrame(overscanFrame.current);
    overscanFrame.current = 0;
    if (immediate !== null) setRange(immediate);
    if (deferred !== null) {
      // The overscan arrives a few rows a frame, so a long jump mounts none of it all at once. Each step reads the
      // range already committed, so two animation frames firing before React commits the first step never coalesce
      // into one double-sized commit, and renders as an ordinary update so syncs a scroll or resize runs cannot interrupt it.
      const step = () => {
        overscanFrame.current = 0;
        const drawn = stepConversationOverscan(latest.current!.range, deferred);
        setRange(drawn);
        // Stryker disable next-line ConditionalExpression,LogicalOperator,EqualityOperator: the rows a step mounts are observed, and their first size report re-plans the window and starts the next step itself, so whether this step asks for another frame shows in no test.
        if (drawn[0] !== deferred[0] || drawn[1] !== deferred[1]) overscanFrame.current = requestAnimationFrame(step);
      };
      overscanFrame.current = requestAnimationFrame(step);
    }
  };
  // Measures the rendered slots; says whether a height changed.
  const measure = () => {
    const { keys: order, offsets: at, total: height, heights: had } = latest.current!;
    let next: Map<string, number> | undefined;
    for (const [key, control] of controls.current) {
      const size = control.parentElement!.offsetHeight;
      if (size && had.get(key) !== size) (next ??= new Map(had)).set(key, size);
    }
    if (!next) return false;
    // The first slot measured before (which the person has seen) that ends below the view's top stays where it
    // shows, so the rows measured above it never push the rows in view.
    const { top } = view();
    // Stryker disable next-line EqualityOperator: a slot that ends exactly at the view's top keeps the next one where it is too.
    const anchor = order.findIndex((key, index) => had.has(key) && (at[index + 1] ?? height) > top);
    scroller.current!.scrollTop += (place(order, next, rowEstimate, rowEstimate).offsets[anchor] ?? 0) - (at[anchor] ?? 0);
    setMeasured({ density, heights: next });
    return true;
  };
  const focusKey = (key: string) => {
    const control = controls.current.get(key);
    // A key moves focus on, so no row held in view before it (one an earlier key reached, or the open row) holds the view
    // now: revealing that row as rows around it are measured would scroll back to it, away from the row the key moves to.
    keepInView.current = null;
    if (!control) {
      focusNext.current = key;
      setReach(key);
    } else if (windowed) {
      // A rendered row has been measured, so it shows now and stays where it shows; a key that leaves focus where it
      // is (Home on the first row) brings no render to wait for.
      control.focus({ preventScroll: true });
      reveal(controls.current, key, "nearest");
      // The scroll's own event may land late, so the window follows the key's scroll from the next frame.
      // Stryker disable next-line BooleanLiteral: the frame's own scrollTop check sets it too.
      scrolled.current = true;
      // Stryker disable next-line CallExpression: cancelling a frame that already ran is a no-op.
      cancelAnimationFrame(selectionFrame.current);
      // Stryker disable next-line ArrowFunction: the observer's next callback makes the same sync.
      selectionFrame.current = requestAnimationFrame(() => sync.current!());
    } else control.focus();
  };

  // The boxes that clip the list, which scroll it and whose size sets its view, and the box that scrolls it.
  // Nothing is read while the list mounts: the first rows render in flow at their estimates, and the observer's first
  // callback, which comes with the page already laid out, finds the boxes, measures the rows and sets the window.
  useLayoutEffect(() => {
    if (!windowed) return;
    const list = listRef.current!;
    let found: HTMLElement[] = [];
    let frame = 0;
    let syncFrame = 0;
    const onScroll = (event: Event) => {
      // Stryker disable next-line ConditionalExpression: a scroll elsewhere would only read a view that has not changed.
      if (event.target === document || found.includes(event.target as HTMLElement)) {
        scrolled.current = true;
        flushSync(() => sync.current!(true));
      }
    };
    const onResize = () => {
      const first = !clips.current;
      // Stryker disable next-line ConditionalExpression: finding the clips again would find the same boxes, which `found` already holds
      if (!clips.current) {
        if (boxes.current) found = boxes.current.clips;
        else {
          let scrolls: HTMLElement | undefined;
          for (let node = list.parentElement; node; node = node.parentElement) {
            const { overflowY } = getComputedStyle(node);
            if (overflowY === "visible") continue;
            found.push(node);
            // Stryker disable next-line LogicalOperator: the window reads the list's rectangle against each clip, so which scroller is kept changes only where scroll events are filtered
            // Stryker disable next-line ConditionalExpression: same reason, the kept scroller does not change what the window shows
            if (!scrolls && /auto|scroll/.test(overflowY)) scrolls = node;
          }
          boxes.current = { clips: found, scroller: scrolls ?? document.scrollingElement };
        }
        clips.current = found;
        scroller.current = boxes.current.scroller;
        document.addEventListener("scroll", onScroll, { capture: true });
        addEventListener("resize", onResize);
        // Boxes above the list are observed after this frame, or the observer reports their first sizes as a loop.
        frame = requestAnimationFrame(() => {
          for (const clip of found) resizes.observe(clip);
        });
      }
      // A change in the view's size, as opposed to the rows', lets the window narrow again.
      const size = `${innerHeight}:${clips.current.map((clip) => clip.clientHeight).join()}`;
      if (viewSize.current && viewSize.current !== size) scrolled.current = true;
      viewSize.current = size;
      // Committed inside this callback, a scrolled list resizes the box around it, a shallower depth, and observes the new rows, which WebKit reports as a "ResizeObserver loop" error; the next frame commits it. The first callback fills a restored view before it paints.
      cancelAnimationFrame(syncFrame);
      if (scroller.current!.scrollTop !== 0) {
        if (first) flushSync(() => sync.current!());
        else syncFrame = requestAnimationFrame(() => flushSync(() => sync.current!()));
      } else sync.current!();
    };
    const resizes = new ResizeObserver(onResize);
    // Stryker disable next-line CallExpression: the rows observed on the first sync also deliver the first callback; observing the list only adds its own later resizes
    resizes.observe(list);
    rows.current = resizes;
    watched.current = new WeakSet();
    return () => {
      rows.current = null;
      synced.current = null;
      clips.current = null;
      // Stryker disable next-line ArrayDeclaration: the effect re-runs with a fresh array; cleanup only drops references
      found = [];
      // Stryker disable next-line CallExpression: a frame cancelled late observes boxes of a disconnected observer, which does nothing
      cancelAnimationFrame(frame);
      cancelAnimationFrame(syncFrame);
      // Stryker disable next-line CallExpression: an overscan step that runs after the list is gone sets the range of an unmounted list, which shows nothing
      cancelAnimationFrame(overscanFrame.current);
      overscanFrame.current = 0;
      document.removeEventListener("scroll", onScroll, { capture: true });
      removeEventListener("resize", onResize);
      resizes.disconnect();
    };
  }, [windowed]);
  useLayoutEffect(() => {
    const was = latest.current;
    latest.current = { keys, offsets, total, range: [start, end], heights };
    // A row that comes or goes above the view leaves the rows in view where they show: the first slot in view that kept
    // a neighbour, so did not move to another place in the list, keeps its place. A list at its top shows the rows that
    // come above its first row.
    if (windowed && was && was.keys !== keys && clips.current) {
      const top = seenView.current;
      if (top > 0) {
        const anchor = was.keys.findIndex((key, at) => {
          const now = indexes.get(key);
          // Stryker disable next-line EqualityOperator: a slot that ends exactly at the view's top keeps the next one where it is too.
          if ((was.offsets[at + 1] ?? was.total) <= top || now === undefined) return false;
          if (keys[now - 1] === was.keys[at - 1]) return true;
          // Stryker disable next-line ConditionalExpression,ArithmeticOperator: the slot after one that kept its next neighbour kept its previous one and moved by the same shift, so it anchors the same; only the last row has no slot after it.
          return keys[now + 1] === was.keys[at + 1];
        });
        // Stryker disable next-line ConditionalExpression: with no anchor the shift reads no slot and is NaN, which scrolls nothing, as 0 does.
        const shift = anchor < 0 ? 0 : offsets[indexes.get(was.keys[anchor]!)!]! - was.offsets[anchor]!;
        // To the nearest whole pixel: WebKit drops a scroll's fraction, and a row measured next moves the view by another fraction.
        // Stryker disable next-line ConditionalExpression: a shift of 0 sets the scroll to where it is.
        if (shift) scroller.current!.scrollTop = Math.round(seenTop.current + shift);
      }
    }
    // The open row is tracked in a short list too, so a list that grows long, or long again, sees no row newly opened.
    const opened = revealed.current;
    revealed.current = current;
    if (!windowed) return;
    // The open conversation's row comes to the middle of the view when it opens out of view, as it may not have
    // rendered yet; one that opens in view stays where it is.
    if (opened !== current) opening.current = revealSelection;
    // Measures what rendered, moves focus to the row the keyboard reached once it has, keeps a row that must show in
    // view while the heights around it settle, and renders the slots in view; on every render, scroll and resize.
    const settleOpening = () => {
      if (opening.current) {
        opening.current = false;
        const row = controls.current.get(current)?.getBoundingClientRect();
        const listTop = listRef.current!.getBoundingClientRect().top;
        const { top, bottom } = view();
        if (row && (row.top - listTop < top || row.bottom - listTop > bottom)) {
          keepInView.current = { key: current, block: "center" };
        }
      }
    };
    sync.current = (fromScroll = false) => {
      settleOpening();
      // A scroll changes no row's height, and the observer measures the rows it draws once the page is laid out, so a
      // scroll's own sync reads none, unless a row is held in view while the heights around it settle.
      const changed = (!fromScroll || keepInView.current !== null) && measure();
      const reached = focusNext.current && controls.current.get(focusNext.current);
      if (reached) {
        keepInView.current = { key: focusNext.current!, block: "nearest" };
        focusNext.current = null;
        reached.focus({ preventScroll: true });
        // Focused, the row is the Tab stop, which stays rendered; kept as the row reached as well, it would stay once focus moved on.
        setReach(null);
      }
      if (keepInView.current) reveal(controls.current, keepInView.current.key, keepInView.current.block);
      // A row to keep in view stays so until nothing new is measured, since rows measured around it may move it.
      if (!changed) keepInView.current = null;
      update();
    };
    // A sync reads layout, which inside a commit lays the page out at once, so a render runs it only when what it
    // places changed: the rows, the window, the heights, the open, reached or focusable row. A row that changes size otherwise
    // (new text) is reported by the observer, once the page is laid out, where reads are free.
    const places = JSON.stringify([keys, start, end, density, reach]);
    const inputs = JSON.stringify([places, current, tabStop]);
    for (const control of controls.current.values()) {
      const slot = control.parentElement!;
      if (watched.current.has(slot)) continue;
      watched.current.add(slot);
      rows.current!.observe(slot);
    }
    if (synced.current?.inputs === inputs && synced.current.heights === heights) return;
    // Stryker disable next-line ConditionalExpression: a changed place with equal heights also gets its sync from the observer and the scroll listener, so skipping it in the commit shows in no test.
    const selectionOnly = !focusNext.current && synced.current?.places === places && synced.current.heights === heights;
    synced.current = { inputs, places, heights };
    // Switching the open row moves nothing: its reveal, if it needs one, reads after the commit instead of in it.
    if (selectionOnly) {
      // Stryker disable next-line CallExpression: cancelling a frame that already ran is a no-op; it matters only when a newer switch arrives first.
      cancelAnimationFrame(selectionFrame.current);
      // Stryker disable next-line ConditionalExpression,LogicalOperator,ArrowFunction,EqualityOperator: the frame only repeats a reveal the observer's next callback also makes, so tests cannot tell the two apart.
      if ((opening.current || keepInView.current) && clips.current) {
        selectionFrame.current = requestAnimationFrame(() => {
          // A switch to a row that is not rendered or already in view needs no reveal, so it measures nothing.
          settleOpening();
          if (keepInView.current) sync.current!();
        });
      }
      return;
    }
    // Until the observer's first callback has found the boxes around the list, nothing is read. Nor is it while the window's
    // slots sit in normal flow, where no row's place waits on a measurement: the rows that rendered are observed, and their
    // first sizes come to the observer once the page is laid out, as a mounting list's do. A row the keyboard reached still
    // takes focus in the commit.
    if (clips.current && (!flow || focusNext.current)) sync.current();
  });

  // The row menu that opened, with Menu's code, and the row it belongs to: by its key, as the row may stop being drawn.
  const [menu, setMenu] = useState<{ M: MenuModule; key: string; name: string; entries: readonly MenuEntry[]; anchor: MenuAnchor; open: boolean } | null>(null);
  const itemOf = (key: string | undefined) => items.find((item) => `row:${item.id}` === key);
  // What a row's or a header's key opens: its menu, named by the row's name or the section's title.
  const menuOf = (key: string | undefined) => {
    const item = itemOf(key);
    if (item !== undefined) return hasMenu(item) ? { name: item.name ?? (item.title as string), entries: item.menu! } : undefined;
    const section = sections.find((candidate) => `section:${candidate.id}` === key);
    return section !== undefined && hasMenu(section) ? { name: section.title, entries: section.menu! } : undefined;
  };
  // The key of the row an event came from: the button around it, as the list registered it.
  const rowAt = (target: EventTarget) => {
    const button = (target as Element).closest("button");
    for (const [key, control] of controls.current) if (control === button) return key;
    return undefined;
  };
  const openMenu = (target: { name: string; entries: readonly MenuEntry[] }, key: string, anchor: MenuAnchor) => {
    const open = (M: MenuModule) => setMenu({ M, key, name: target.name, entries: target.entries, anchor, open: true });
    // Loaded already (the first row with a menu loads it), it opens within the event, before the next frame.
    if (menuLoaded) flushSync(() => open(menuLoaded!));
    else void loadMenu(open);
  };
  // Where focus went outside the open menu: a chosen item that moved it to a field. Menu puts it back there as it closes.
  // Base UI's focus guards beside the menu are the menu's own, as Menu counts them: focus that meets one has not moved away,
  // and counting it left focus on the page's body when Escape closed the menu before the guard had gone.
  const movedAway = useRef<Element | null>(null);
  const menuOpen = menu?.open === true;
  useEffect(() => {
    if (!menuOpen) return;
    movedAway.current = null;
    const away = (event: FocusEvent) => {
      const target = event.target as Element;
      if (target.closest('[data-ouro="menu-positioner"], [data-base-ui-focus-guard]') === null) movedAway.current = target;
    };
    document.addEventListener("focusin", away);
    // Stryker disable next-line ArrowFunction,StringLiteral: a listener left from an earlier opening records only what the next opening clears as it starts; removing it frees memory only.
    return () => document.removeEventListener("focusin", away);
  }, [menuOpen]);
  const closeMenu = () => {
    const key = menu!.key;
    setMenu((previous) => previous && { ...previous, open: false });
    // Back to the row once Menu has finished closing, unless the chosen item moved focus elsewhere; drawn again first if it
    // was scrolled out of the window.
    // An entry that took the row away (Archive) leaves focus to the row now in its place.
    const before = keys;
    setTimeout(() => {
      if (movedAway.current?.isConnected) return;
      const active = document.activeElement as Element;
      const { keys: now, focusKey: focus } = handlers.current;
      if (active !== document.body && active.closest('[data-ouro="menu-positioner"]') === null) return;
      const next = landing(key, before, now);
      if (next !== undefined) focus(next);
      else emptyRef.current!.focus();
    });
  };
  // A finger resting on a row: where, and the timer that opens its menu. The click that ends a press that opened one is the menu's.
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const pressed = useRef(false);
  const endPress = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  const onPointerDown = (event: PointerEvent<HTMLUListElement>) => {
    endPress();
    pressed.current = false;
    dragged.current = false;
    if (event.pointerType === "mouse") return;
    const key = rowAt(event.target);
    const item = menuOf(key);
    if (item === undefined) return;
    const { clientX: x, clientY: y } = event;
    press.current = {
      x,
      y,
      timer: setTimeout(() => {
        press.current = null;
        pressed.current = true;
        openMenu(item, key!, { x, y });
      }, LONG_PRESS),
    };
  };
  const onPointerMove = (event: PointerEvent<HTMLUListElement>) => {
    if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > PRESS_SLOP) endPress();
  };
  const onContextMenu = (event: MouseEvent<HTMLUListElement>) => {
    const key = rowAt(event.target);
    const item = menuOf(key);
    if (item === undefined) return;
    event.preventDefault();
    openMenu(item, key!, { x: event.clientX, y: event.clientY });
  };
  const onClickCapture = (event: MouseEvent<HTMLUListElement>) => {
    // The click that ends a drag is not a press on the header.
    if (!pressed.current && !dragged.current) return;
    pressed.current = false;
    dragged.current = false;
    event.preventDefault();
    event.stopPropagation();
  };
  // Stryker disable next-line MethodExpression,ConditionalExpression,LogicalOperator: Menu's code, once loaded by any list, stays loaded, so no test can tell when this one asked for it.
  const withMenus = items.some(hasMenu) || sections.some(hasMenu);
  // Stryker disable next-line CallExpression,ArrowFunction,BlockStatement,ConditionalExpression,ArrayDeclaration: Menu's code, once loaded by any list, stays loaded, so no test can tell when this one asked for it.
  useLayoutEffect(() => {
    // Stryker disable next-line ConditionalExpression: Menu's code, once loaded by any list, stays loaded, so no test can tell when this one asked for it.
    if (withMenus) void loadMenu();
  },
  // Stryker disable next-line ArrayDeclaration: Menu's code, once loaded by any list, stays loaded, so no test can tell when this one asked for it.
  [withMenus]);

  // Moving a section: the person's order shows at once, and the app hears of a landing in a new place. React keeps focus
  // on a header or handle it moves.
  const [grabbed, setGrabbedState] = useState<{ id: string; original: string[] } | null>(null);
  // Keys can arrive before React renders again, so the handlers read these refs, which each handler updates at once.
  const grabbedRef = useRef(grabbed);
  const idsRef = useRef(ids);
  useLayoutEffect(() => {
    idsRef.current = ids;
  });
  const setGrabbed = (next: { id: string; original: string[] } | null) => {
    grabbedRef.current = next;
    setGrabbedState(next);
  };
  const setOrder = (next: string[]) => {
    idsRef.current = next;
    setReordered({ key: reorderKey, ids: next });
  };
  const dragged = useRef(false);
  const labels = {
    pickedUp: reorderMessages?.pickedUp ?? "{label} picked up. Position {n} of {total}.",
    moved: reorderMessages?.moved ?? "{label} moved. Position {n} of {total}.",
    dropped: reorderMessages?.dropped ?? "{label} dropped. Position {n} of {total}.",
    putBack: reorderMessages?.putBack ?? "{label} put back. Position {n} of {total}.",
    instructions: reorderMessages?.instructions ?? "Press Space to pick up, then use the arrow keys to move, Space to drop, and Escape to cancel.",
  };
  const say = (template: string, id: string, order: readonly string[]) => {
    const shownIds = order.filter((other) => movable.includes(other));
    announce(fillLabel(template, sections.find((section) => section.id === id)!.title, shownIds.indexOf(id) + 1, shownIds.length));
  };
  const land = (id: string, original: readonly string[], next: string[]) => {
    setOrder(next);
    const from = original.indexOf(id);
    const to = next.indexOf(id);
    if (from !== to) onSectionsReorder?.(next, { id, from, to });
  };
  // The order with the section a step up or down among those that show; the same order at an end.
  const step = (id: string, from: string[], by: -1 | 1) => {
    const shownIds = from.filter((other) => movable.includes(other));
    const target = shownIds[shownIds.indexOf(id) + by];
    return target === undefined ? from : moveItem(from, from.indexOf(id), from.indexOf(target));
  };
  const drop = (id: string, original: readonly string[]) => {
    setGrabbed(null);
    land(id, original, idsRef.current);
    say(labels.dropped, id, idsRef.current);
  };
  const onHandleKey = (event: KeyboardEvent<HTMLButtonElement>, id: string) => {
    if (event.key === " ") {
      event.preventDefault();
      if (event.repeat) return;
      const held = grabbedRef.current;
      if (held === null) {
        setGrabbed({ id, original: idsRef.current });
        say(labels.pickedUp, id, idsRef.current);
      } else drop(id, held.original);
    } else if (grabbedRef.current === null) {
      // As on the … button: Left and Escape go back to the header, Right on to the … button.
      if (event.key === "ArrowLeft" || event.key === "Escape") {
        event.preventDefault();
        (event.currentTarget.previousElementSibling as HTMLElement).focus();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        (event.currentTarget.nextElementSibling as HTMLElement | null)?.focus();
      }
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const next = step(id, idsRef.current, event.key === "ArrowUp" ? -1 : 1);
      setOrder(next);
      say(labels.moved, id, next);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      const { original } = grabbedRef.current!;
      setOrder(original);
      setGrabbed(null);
      say(labels.putBack, id, original);
    }
  };
  // Alt+Up and Alt+Down on a header move its section at once, open or closed.
  const nudge = (event: KeyboardEvent<HTMLButtonElement>, id: string) => {
    event.preventDefault();
    const next = step(id, idsRef.current, event.key === "ArrowUp" ? -1 : 1);
    land(id, idsRef.current, next);
    say(labels.moved, id, next);
  };

  // Dragging a header with a mouse, or a grip with any pointer: the section follows the pointer, and the header it would take
  // the place of shows a line.
  type Spot = { id: string; el: HTMLElement; top: number };
  const drag = useRef<{ id: string; movable: boolean; own: HTMLElement; spots: Spot[]; from: number; to: number; base: number; cancelled: boolean; stop?: () => void } | null>(null);
  // A header let go springs from where it shows into its place, at the speed it was let go with (MC-06); a press catches it there.
  const reduced = useReducedMotion();
  const settling = useRef<{ el: HTMLElement; handle: SpringHandle } | null>(null);
  const settleHeader = (el: HTMLElement, from: number, velocity: number) => {
    // The first frame draws before the page paints, so the header never shows in its place before the spring starts.
    // With reduced motion the spring jumps there at once.
    settling.current = { el, handle: spring({ from, to: 0, velocity, reduced, element: el, onUpdate: (value) => (el.style.transform = value === 0 ? "" : `translateY(${value}px)`) }) };
  };
  /** Stops a header still springing into place, where it shows, and says how far from its place that is. */
  const catchHeader = (el: HTMLElement): number => {
    const held = settling.current;
    if (held?.el !== el) return 0;
    return held.handle.stop().value;
  };
  type Held = { own: HTMLElement; ghost?: HTMLElement | undefined; spots: readonly { el: HTMLElement }[]; cancelled: boolean; stop?: () => void };
  const clearDrag = (held: Held) => {
    for (const spot of held.spots) spot.el.removeAttribute("data-drop");
    held.own.style.transform = "";
    held.own.removeAttribute("data-dragging");
    held.own.style.opacity = "";
    held.ghost?.remove();
  };
  // Escape puts what is dragged back where it began, and its release then moves nothing.
  const lift = (held: Held) => {
    dragged.current = true;
    held.own.setAttribute("data-dragging", "");
    const escape = (key: globalThis.KeyboardEvent) => {
      if (key.key !== "Escape") return;
      key.preventDefault();
      key.stopPropagation();
      held.cancelled = true;
      clearDrag(held);
    };
    addEventListener("keydown", escape, true);
    held.stop = () => removeEventListener("keydown", escape, true);
  };
  const gesture = useDrag({
    // Stryker disable next-line StringLiteral: any axis but "x" is the vertical one.
    axis: "y",
    crossAxis: "ignore",
    onPress: (event) => {
      const el = (event.target as Element).closest("[data-ouro-reorder]")!;
      // A finger or pen scrolls from the header; a mouse drags by it, and anything by the grip.
      const movable = event.pointerType === "mouse" || el.hasAttribute("data-ouro-reorder-handle");
      const own = el.closest<HTMLElement>("[data-ouro-section-header]")!;
      // Stryker disable next-line ArrayDeclaration: a press ends a drag only once it has started, which finds the spots.
      drag.current = { id: el.getAttribute("data-ouro-reorder")!, movable, own, spots: [], from: 0, to: 0, base: catchHeader(own), cancelled: false };
    },
    onPressEnd: () => {
      // Only pressed: a header caught on its way goes on into its place.
      const held = drag.current!;
      drag.current = null;
      if (held.base !== 0) settleHeader(held.own, held.base, 0);
    },
    onStart: () => {
      const held = drag.current!;
      if (!held.movable) return false;
      // Headers are all one height, so their tops order them as their middles would.
      held.spots = [...listRef.current!.querySelectorAll<HTMLElement>("[data-ouro-section-header]")].map((el) => ({ id: el.getAttribute("data-ouro-section-header")!, el, top: el.getBoundingClientRect().top }));
      held.from = held.to = held.spots.findIndex((spot) => spot.id === held.id);
      lift(held);
      return undefined;
    },
    onMove: ({ delta }) => {
      const held = drag.current!;
      if (held.cancelled) return;
      held.own.style.transform = `translateY(${held.base + delta}px)`;
      // A header caught on its way is drawn base px from its place, as its spot's top was read; dropIndex leaves its own out.
      const to = dropIndex(held.spots.map((spot) => spot.top), held.from, held.spots[held.from]!.top + delta);
      held.to = to;
      // Stryker disable next-line EqualityOperator: the line shows only where it would land is not where it began, where > and >= agree.
      held.spots.forEach((spot, at) => (at === to && to !== held.from ? spot.el.setAttribute("data-drop", to > held.from ? "after" : "before") : spot.el.removeAttribute("data-drop")));
    },
    onEnd: ({ cancelled, velocity }) => {
      const held = drag.current!;
      drag.current = null;
      held.stop!();
      // Escape put it back already.
      if (held.cancelled) return;
      const shown = held.own.getBoundingClientRect().top;
      clearDrag(held);
      if (!cancelled) flushSync(() => land(held.id, ids, moveItem(ids, ids.indexOf(held.id), ids.indexOf(held.spots[held.to]!.id))));
      const header = listRef.current!.querySelector<HTMLElement>(`[data-ouro-section-header="${CSS.escape(held.id)}"]`)!;
      settleHeader(header, shown - header.getBoundingClientRect().top, cancelled ? 0 : velocity);
    },
  });
  // The header takes a mouse's drag only, so a finger's touch moves on it stay the page's scroll.
  const { ref: gripRef, ...headerDrag } = gesture;

  // Dragging a row with a mouse onto a section that takes rows: the row follows the pointer, and the section it would land
  // in lights, its header and its rows, since the row it carries may cover the header. A finger or pen scrolls and
  // long-presses the row as before.
  type Into = { id: string; title: string; el: HTMLElement; top: number; bottom: number; left: number; right: number };
  const carry = useRef<{ item: ConversationListItem; mouse: boolean; own: HTMLElement; ghost?: HTMLElement | undefined; spots: Into[]; to: Into | undefined; cancelled: boolean; stop?: () => void } | null>(null);
  const rowGesture = useDrag({
    // Stryker disable next-line StringLiteral: any axis but "x" is the vertical one.
    axis: "y",
    crossAxis: outsideDrops ? "follow" : "ignore",
    onPress: (event) => {
      const key = rowAt(event.target!)!;
      carry.current = { item: itemOf(key)!, mouse: event.pointerType === "mouse", own: controls.current.get(key)!.parentElement!, spots: [], to: undefined, cancelled: false };
    },
    onStart: () => {
      const held = carry.current!;
      if (!held.mouse) return false;
      // A section takes the row from its header to its last row drawn; one whose header is not drawn takes none. Each of
      // its parts drawn is a spot, so all of them light.
      for (const { section } of groupsShown) {
        if (section.acceptsItems !== true || section.id === held.item.section) continue;
        const group = listRef.current!.querySelector(`[data-ouro-conversation-section="${CSS.escape(section.id)}"]`);
        const header = group?.querySelector<HTMLElement>('[data-ouro-control="conversation-list"][data-ouro-part="section"]');
        if (!header) continue;
        const parts = [header, ...group!.querySelectorAll<HTMLElement>('[data-ouro-control="conversation-list"][data-ouro-part="row"]')];
        const boxes = parts.map((part) => part.getBoundingClientRect());
        const top = Math.min(...boxes.map((box) => box.top));
        const bottom = Math.max(...boxes.map((box) => box.bottom));
        const left = listRef.current!.getBoundingClientRect().left;
        const right = listRef.current!.getBoundingClientRect().right;
        for (const el of parts) held.spots.push({ id: section.id, title: section.title, el, top, bottom, left: outsideDrops ? left : -Infinity, right: outsideDrops ? right : Infinity });
      }
      if (outsideDrops) {
        for (const el of document.querySelectorAll<HTMLElement>("[data-drop-id]")) {
          if (listRef.current!.contains(el)) continue;
          const box = el.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) continue;
          held.spots.push({ id: el.dataset.dropId!, title: el.dataset.dropLabel ?? el.textContent, el, top: box.top, bottom: box.bottom, left: box.left, right: box.right });
        }
      }
      if (held.spots.length === 0) return false;
      lift(held);
      if (outsideDrops) {
        // The list clips what leaves it, so a copy of the row follows the pointer over the page, and the row itself stays, dimmed, where it is.
        const box = held.own.getBoundingClientRect();
        const ghost = held.own.cloneNode(true) as HTMLElement;
        for (const el of [ghost, ...ghost.querySelectorAll<HTMLElement>("[id]")]) el.removeAttribute("id");
        ghost.setAttribute("aria-hidden", "true");
        ghost.inert = true;
        ghost.style.cssText = `position:fixed;margin:0;pointer-events:none;z-index:2147483000;left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px;`;
        document.body.append(ghost);
        held.ghost = ghost;
        held.own.style.opacity = "0.4";
      }
      return undefined;
    },
    onMove: ({ delta, crossDelta, event }) => {
      const held = carry.current!;
      if (held.cancelled) return;
      if (held.ghost) held.ghost.style.transform = `translate(${crossDelta}px, ${delta}px)`;
      else held.own.style.transform = `translateY(${delta}px)`;
      // Stryker disable next-line EqualityOperator: a pointer exactly on a section's top or bottom edge may land in it or not.
      held.to = held.spots.find((spot) => event.clientY >= spot.top && event.clientY < spot.bottom && event.clientX >= spot.left && event.clientX <= spot.right);
      for (const spot of held.spots) {
        if (spot.id === held.to?.id) spot.el.setAttribute("data-drop", "into");
        else spot.el.removeAttribute("data-drop");
      }
    },
    onEnd: ({ cancelled }) => {
      const held = carry.current!;
      carry.current = null;
      held.stop!();
      clearDrag(held);
      if (cancelled || held.cancelled || !held.to || !onItemMove) return;
      announce(itemMovedMessage.replaceAll("{label}", held.item.name ?? (held.item.title as string)).replaceAll("{section}", held.to.title));
      onItemMove(held.item.id, held.to.id);
    },
  });
  const grab = onItemMove ? rowGesture.onPointerDown : undefined;

  const move = (event: KeyboardEvent<HTMLButtonElement>, key: string) => {
    // Shift+F10 and the Menu key open a row's menu beside it, as a right-click does at the pointer.
    if ((event.key === "F10" && event.shiftKey) || event.key === "ContextMenu") {
      // A key names a row or a header drawn from the props now.
      const target = menuOf(key);
      if (target === undefined) return;
      event.preventDefault();
      return openMenu(target, key, frozen(event.currentTarget));
    }
    // Right on a row with actions goes to the first of them, or its more button, whichever shows.
    const item = itemOf(key);
    if (event.key === "ArrowRight" && item !== undefined && hasActions(item)) {
      event.preventDefault();
      trailing(event.currentTarget.parentElement!)[0]?.focus();
      return;
    }
    if (event.key === "ArrowRight" && (menuOf(key) !== undefined || movable.some((id) => key === `section:${id}`))) {
      const more = event.currentTarget.nextElementSibling as HTMLElement | null;
      event.preventDefault();
      // Stryker disable next-line OptionalChaining: a row with a menu always renders the more button right after it.
      more?.focus();
      return;
    }
    const to = moves[event.key];
    if (!to) return;
    event.preventDefault();
    focusKey(keys[to(keys.indexOf(key), keys.length - 1)]!);
  };
  // The rows are memoised, so they call the latest handlers through these stable ones.
  const more = (key: string, anchor: HTMLElement) => openMenu(menuOf(key)!, key, frozen(anchor));
  // Stryker disable next-line ObjectLiteral: the layout effect below sets the handlers before any row can call them.
  const handlers = useRef({ onSelect, move, more, focusKey, keys });
  useLayoutEffect(() => {
    handlers.current = { onSelect, move, more, focusKey, keys };
  });
  const onPick = useCallback((id: string, event: MouseEvent<HTMLButtonElement>) => {
    const { onSelect: select } = handlers.current;
    if (select.length > 1) select(id, event);
    else (select as (id: string) => void)(id);
  },
  // Stryker disable next-line ArrayDeclaration: the callback reads only a ref, so any constant list keeps it stable.
  []);
  // Stryker disable next-line ArrayDeclaration: the callback reads only a ref, so any constant list keeps it stable.
  const onKey = useCallback((event: KeyboardEvent<HTMLButtonElement>, key: string) => handlers.current.move(event, key), []);

  // Stryker disable next-line ArrayDeclaration: the callback reads only a ref, so any constant list keeps it stable.
  const onMore = useCallback((key: string, anchor: HTMLElement) => handlers.current.more(key, anchor), []);
  // A row that goes while focus is in it (an action of its own archived it) hands focus to the row now in its place,
  // or the one before it at the end, so a keyboard keeps working down the list, and the last row to the empty message.
  const onLeave = useCallback((key: string, slot: HTMLLIElement) => {
    if (!slot.contains(document.activeElement)) return;
    const before = handlers.current.keys;
    queueMicrotask(() => {
      // Focus is on the body once the element holding it has left the page, unless the app has put it somewhere already.
      if (document.activeElement !== document.body) return;
      const { keys: now, focusKey: focus } = handlers.current;
      const next = landing(key, before, now);
      if (next !== undefined) focus(next);
      else emptyRef.current!.focus();
    });
  },
  // Stryker disable next-line ArrayDeclaration: the callback reads only a ref, so any constant list keeps it stable.
  []);

  const rowFor = (item: ConversationListItem, position: number, count: number) => {
    const key = `row:${item.id}`;
    const placement = windowed ? slot(key) : undefined;
    return (
      <Row
        key={item.id}
        item={item}
        rowKey={key}
        density={density}
        unreadLabel={unreadLabel}
        draftLabel={draftLabel}
        membersText={item.members !== undefined && item.members.length > 0 ? membersLabel(item.members.map((member) => member.name)) : undefined}
        selected={item.id === selectedId}
        tabStop={key === tabStop}
        windowed={windowed}
        minHeight={lines && density === "comfortable" ? rowHeights[lines] : undefined}
        top={windowed ? placement!.style.top : 0}
        paddingTop={placement?.style.paddingTop}
        slotClass={placement?.className}
        position={position}
        count={count}
        register={register}
        onPick={onPick}
        onKey={onKey}
        onActive={setActive}
        moreLabel={moreLabel}
        actionsLabel={actionsLabel}
        onMore={onMore}
        onLeave={onLeave}
        onGrab={grab}
      />
    );
  };

  const outer = loose.length + groupsShown.length;
  return (
    <div
      data-slot="conversation-list"
      {...rest}
      data-ouro="conversation-list"
      data-density={density}
      data-spacing={tight ? "tight" : "roomy"}
      style={{ ...rest.style, "--conversation-list-gap": tight ? "calc(var(--spacing) * 0.5)" : "var(--ouro-gap-min)", "--conversation-list-line-gap": tight ? "0px" : "calc(var(--spacing) * 0.5)" } as CSSProperties}
      // Forced colours draw each row's rule (see controlClass above), not a box around the list, so an app's own frame is never doubled.
      className={cn("box-border min-w-0", className)}
    >
      {items.length === 0 ? (
        <p ref={emptyRef} tabIndex={-1} data-slot="conversation-list-empty" className={cn("m-0 rounded-(--ouro-row-radius,var(--radius-ouro-md)) px-3 py-2 text-sm outline-ring -outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid", quiet)}>
          {empty}
        </p>
      ) : (
        // Focus moving to another control sets it again; leaving the list hands the stop back to the open conversation.
        // The window losing focus blurs the row too, but focus stays on it, and so do the stop and the row.
        <ul
          ref={listRef}
          data-slot="conversation-list-items"
          aria-label={label}
          onBlur={() => {
            // Stryker disable next-line StringLiteral: no control's key is this string, which is all "nothing has focus" needs.
            if (!listRef.current!.contains(document.activeElement)) setActive("");
          }}
          onContextMenu={onContextMenu}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPress}
          onPointerCancel={endPress}
          onClickCapture={onClickCapture}
          className={cn(listClass, windowed && "relative block")}
          style={windowed ? { height: total } : listGap}
        >
          {loose.map((item, index) => rendered(`row:${item.id}`) && rowFor(item, index + 1, outer))}
          {groupsShown.map(({ section, rows }, index) => {
            const key = `section:${section.id}`;
            const open = isOpen(section);
            const groupId = `${baseId}-section-${index}`;
            const shownRows = open || !windowed ? rows.flatMap((item, at) => (rendered(`row:${item.id}`) ? [rowFor(item, at + 1, rows.length)] : [])) : [];
            if (windowed && !rendered(key) && shownRows.length === 0) return null;
            const withMore = hasMenu(section);
            const reorderable = section.reorderable === true;
            // The header names its rows' list in aria-controls while the list is in the page: open, and closing too.
            const headerFor = (listShown: boolean) => {
              const headerButton = (
                <button
                  key={0}
                  data-slot="conversation-list-section-toggle"
                  ref={controlRef(key)}
                  type="button"
                  data-ouro-control="conversation-list"
                  data-ouro-part="section"
                  aria-expanded={open}
                  aria-controls={listShown ? groupId : undefined}
                  tabIndex={key === tabStop ? 0 : -1}
                  onClick={() => toggle(section, !open)}
                  onKeyDown={(event) => {
                    if (reorderable && event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown") && !event.defaultPrevented) nudge(event, section.id);
                    else if ((event.key === "ArrowRight" && !open) || (event.key === "ArrowLeft" && open)) {
                      event.preventDefault();
                      toggle(section, !open);
                    } else move(event, key);
                  }}
                  onFocus={() => setActive(key)}
                  {...(reorderable ? { ...headerDrag, "data-ouro-reorder": section.id } : undefined)}
                  className={cn(controlClass, hoverEdge, headerClass, withMore && "[-webkit-touch-callout:none]", reorderable && withMore ? "pe-[5.5rem]" : (reorderable || withMore) && "pe-ouro-9")}
                >
                  <Chevron open={open} />
                  <span data-slot="conversation-list-section-title" data-ouro-conversation-section-title="" className="min-w-0 truncate font-semibold">
                    {section.title}
                  </span>
                  {shown(section.note) && (
                    <span data-slot="conversation-list-section-note" data-ouro-conversation-section-note="" className={cn("min-w-0 max-w-max flex-[1_1_0%] truncate text-xs", quiet)}>
                      {section.note}
                    </span>
                  )}
                  {!open && rows.some((item) => item.unread) && (
                    <span data-slot="conversation-list-section-unread" className="ms-auto flex shrink-0 items-center">
                      <UnreadDot data-ouro-conversation-unread="" label={unreadLabel} />
                    </span>
                  )}
                </button>
              );
              return withMore || reorderable ? (
                <div
                  key={0}
                  data-slot="conversation-list-section-header"
                  data-ouro-section-header={reorderable ? section.id : undefined}
                  // Lifted while it is dragged. The line where it would land is in the gap above or below
                  // a header: below by default, where an absolute box with no top sits after the header's button.
                  className={
                    `group/row relative ${liftedClass} ` +
                    "after:pointer-events-none after:absolute after:inset-x-0 data-drop:after:h-0.5 data-drop:after:bg-ring forced-colors:after:bg-[Highlight] data-[drop=before]:after:-top-0.5"
                  }
                >
                  {headerButton}
                  {reorderable && (
                    <button
                      data-slot="conversation-list-section-handle"
                      {...headerDrag}
                      ref={gripRef}
                      type="button"
                      tabIndex={-1}
                      data-ouro-control="conversation-list"
                      data-ouro-part="section-handle"
                      data-ouro-reorder={section.id}
                      data-ouro-reorder-handle=""
                      data-grabbed={grabbed?.id === section.id || undefined}
                      aria-describedby={`${baseId}-reorder`}
                      onFocus={() => setActive(key)}
                      onKeyDown={(event) => onHandleKey(event, section.id)}
                      // Focus the person moves elsewhere drops a picked-up section where it is.
                      onBlur={() => grabbedRef.current !== null && drop(grabbedRef.current.id, grabbedRef.current.original)}
                      className={cn(
                        "press absolute box-border flex h-ouro-5 w-ouro-7 cursor-grab touch-none items-center justify-center rounded-(--ouro-row-radius,var(--radius-ouro-md)) border-0 bg-transparent p-0 text-muted-foreground top-1/2 -translate-y-1/2",
                        withMore ? "end-[2.75rem]" : "end-3",
                        "[-webkit-tap-highlight-color:transparent] outline-ring outline-offset-0 focus-visible:outline-2 focus-visible:outline-solid",
                        "transition-opacity duration-(--ouro-duration-fast) ease-[ease] group-has-focus-visible/row:transition-none pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100 pointer-fine:group-focus-within/row:opacity-100",
                        "pointer-fine:hover:bg-[color:var(--ouro-row-pressed,var(--muted))] data-grabbed:bg-accent data-grabbed:text-accent-foreground",
                      )}
                    >
                      <TouchTarget fine />
                      <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <circle cx="6" cy="4" r="1.2" />
                        <circle cx="10" cy="4" r="1.2" />
                        <circle cx="6" cy="8" r="1.2" />
                        <circle cx="10" cy="8" r="1.2" />
                        <circle cx="6" cy="12" r="1.2" />
                        <circle cx="10" cy="12" r="1.2" />
                      </svg>
                      <span data-slot="conversation-list-section-handle-label" className="sr-only">{`${reorderLabel} ${section.title}`}</span>
                    </button>
                  )}
                  {withMore && <MoreButton rowKey={key} name={section.title} moreLabel={moreLabel} onMore={onMore} className="top-1/2 -translate-y-1/2" />}
                </div>
              ) : (
                headerButton
              );
            };
            return (
              <li
                key={key}
                data-slot="conversation-list-section"
                data-ouro-conversation-section={section.id}
                aria-posinset={windowed ? loose.length + index + 1 : undefined}
                aria-setsize={windowed ? outer : undefined}
                className={windowed ? "m-0 p-0" : "m-0 p-0 not-first:mt-2"}
              >
                {windowed && rendered(key) && <div {...slot(key)}>{headerFor(open)}</div>}
                {windowed ? (
                  open &&
                  // Stryker disable next-line ConditionalExpression,EqualityOperator: an empty <div> and an empty <ul> differ only for assistive tech, which the accessibility-tree test covers for open sections with rows outside the window
                  (shownRows.length > 0 ? (
                    <ul id={groupId} data-slot="conversation-list-section-rows" aria-label={section.title} className="m-0 list-none p-0">
                      {shownRows}
                    </ul>
                  ) : (
                    // The section's rows are all outside the window: no list, so none reads as empty, but the header's aria-controls still finds this.
                    <div id={groupId} />
                  ))
                ) : (
                  // The rows stay mounted so the section's height eases to and from its rows instead of snapping the whole list.
                  <CssPanel open={open} onFound={() => toggle(section, true)} before={headerFor}>
                    <ul id={groupId} data-slot="conversation-list-section-rows" aria-label={section.title} className={cn(listClass, "mt-(--conversation-list-gap)")} style={listGap}>
                      {shownRows}
                    </ul>
                  </CssPanel>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {movable.length > 0 && (
        <span id={`${baseId}-reorder`} hidden>
          {labels.instructions}
        </span>
      )}
      {menu !== null && <menu.M.Menu anchor={menu.anchor} open={menu.open} onOpenChange={(open) => !open && closeMenu()} aria-label={menu.name} items={menu.entries} />}
    </div>
  );
}
