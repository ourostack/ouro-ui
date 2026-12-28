# ConversationList

Generated from the source beside it and installed with it, so the two match.

A list of conversations to choose from: each row shows the avatar, the title, when the latest message arrived and a line of it, and marks unread conversations with a bold title and a dot. The open conversation's row is highlighted, under the pointer too, and marked `aria-current`. The list is a single stop for the Tab key, which lands on the open conversation; Up and Down arrows move between rows, Home and End jump to the first and last, and Enter, Space or a click calls `onSelect`. Rows can group under `sections`, whose headers open and close them.

```tsx
import { ConversationList } from "@/components/ouro/conversation-list/conversation-list";

<ConversationList label="Conversations" items={conversations} selectedId={openId} onSelect={setOpenId} />
<ConversationList label="Chats" sections={[{ id: "pinned", title: "Pinned" }]} items={[{ id: "ana", title: "Ana Lind", section: "pinned" }]} onSelect={open} />
```

- Use `ItemGroup` instead for a static list with nothing open, and `Tabs` for a handful of views that switch in place.

Props (* is required):
- actionsLabel: string = "Actions for". What screen readers hear before a row's name on the bar of its `actions`, for other languages.
- className: string. Layout only: width, margins, grid placement (`w-*`). Appearance classes warn in development.
- density: "comfortable" | "compact" = "comfortable". `compact` drops the preview line and uses a smaller avatar.
- draftLabel: string = "Draft:". The words before a row's `draft`, for other languages.
- empty: ReactNode = "Nothing here yet". What shows when `items` is empty.
- estimatedRowHeight: number = The row height of the `density`. How tall a row is, in pixels, before it is measured: the first render mounts as many rows as fill the view at this height, and the space of rows not drawn is counted with it.
- firstViewHeight: number. How tall the list's first view is, in pixels: a long list's first render mounts the rows that fit it.
- itemMovedMessage: string = "{label} moved to {section}.". What screen readers hear when a dragged row lands in a section, for other languages: `{label}` is the row's name and `{section}` the section's title.
- items*: readonly ConversationListItem[]. The conversations, in the order they show.
- label*: string. What the list is, for screen readers ("Conversations"). Required, so the list has a name.
- lines: "two-line" | "three-line". How many lines the rows draw.
- membersLabel: ((names: readonly string[]) => string) = "group chat with" the first two names, then the rest's count ("and 2 others"). What screen readers hear after a group chat's title, from its `members`' names, for other languages.
- moreLabel: string = "More options for". What screen readers hear before a row's name on its more button, for other languages.
- onItemMove: ((id: string, sectionId: string) => void). Called with a row's `id` and a section's when the person drags the row with a mouse onto a section that `acceptsItems`.
- onSectionOpenChange: ((id: string, open: boolean) => void). Called with a section's `id` and whether it is now open, when its header is pressed.
- onSectionsReorder: ((ids: string[], move: ConversationListSectionMove) => void). Called when a `reorderable` section lands in a new place, with the ids of the reorderable sections in their new order and the move.
- onSelect*: (id: string, event: MouseEvent<HTMLButtonElement>) => void. Called with a row's `id` when it is chosen by a click, a tap, Enter or Space.
- outsideDrops: boolean = false. Whether a row dragged with a mouse can also be dropped on elements outside the list that carry `data-drop-id="<id>"`, such as the folders of a sidebar.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- reorderLabel: string = "Move section". What screen readers hear before a section's title on its grip button, for other languages.
- reorderMessages: ConversationListReorderMessages. What screen readers hear as a section is picked up, moved, dropped and put back, for other languages.
- revealSelection: boolean = true. Whether a changed selection brings its row into view. Disable for an automatic restore that must retain the viewport.
- sections: readonly ConversationListSection[]. The headers the rows group under, in order. A row names its header in `section`, and a section without rows is left out.
- selectedId: string | null. The `id` of the open conversation. Its row is highlighted and marked `aria-current`.
- spacing: "roomy" | "tight" = "roomy". How close the rows sit.
- unreadLabel: string = "Unread". What screen readers hear for an unread row's dot, and a closed section's, for other languages.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.

```ts
type AvatarColor = "colorful" | "brand" | "neutral";
interface AvatarMember {
  /** The member's name: their initial comes from it, and screen readers hear it in the group's name. */
  name: string;
  /** The member's picture. Until it loads, and if it fails, their initial shows in their hue. */
  src?: string | undefined;
  /** What their hue is picked from, when it should not be `name`, as Avatar's `idForColor`. */
  idForColor?: string | undefined;
  /** The letters to take their initial from, when it should not come from `name`. */
  initials?: string | undefined;
  /** A decorative icon to show instead of the member's initials, as Avatar's `icon` does. A one-to-one chat shows it until the member's picture loads; multi-member slices ignore it. */
  icon?: ReactNode | undefined;
  /** The member's color mode. In a one-to-one chat it overrides Avatar's `color`; multi-member slices ignore it. The colorful mode picks from `idForColor` or their name. */
  color?: AvatarColor | undefined;
}
interface ConversationListContentTitle {
  /** What the row shows as the conversation's name. */
  title: ReactNode;
  /** The conversation's name as text: what screen readers hear in place of the title, and the avatar's initials come from it. */
  name: string;
}
type ConversationListItem = ConversationListItemFields & (ConversationListTextTitle | ConversationListContentTitle);
interface ConversationListItemFields {
  /** Identifies the conversation; `onSelect` receives it. */
  id: string;
  /** A quiet tag right after the title, such as "AI agent" for an agent or "Guest": small and muted, not a badge, and read after the title ("Halden, AI agent"). In a narrow row the title shortens and the tag stays whole. */
  nameTag?: string | undefined;
  /** A muted name after the title, on its line, such as the team a channel belongs to: "Design reviews · Launch team". Text, or content such as `<EmojiText>` to draw its emoji as pictures. */
  where?: ReactNode;
  /** A second line under the title, such as the group a topic belongs to. */
  subtitle?: string | undefined;
  /** A line between the title and the preview that says what happened and where, as an activity feed shows it: the title names the person, this line "mentioned you in Design reviews", and the preview the message. */
  context?: ReactNode;
  /** The latest message, cut to one line. `density="compact"` hides it. */
  preview?: ReactNode;
  /** The first words of a message the person started here and has not sent. */
  draft?: ReactNode;
  /** When the latest message arrived, already formatted ("9:41", `<RelativeTime>`). */
  time?: ReactNode;
  /** With a `context` line, keep the time on the title line opposite the name, as a mail list does, instead of moving it to the row's last line. */
  timeOnTitle?: boolean | undefined;
  /** There are messages the person has not read: the title is bold and a dot shows. */
  unread?: boolean | undefined;
  /** A small status mark beside the time, in the muted color, such as a pin or a muted bell. It sits in the row's trailing column, never before the title, so every row's title starts at the same left edge. */
  status?: ReactNode;
  /** Small marks after the title, such as a `<Badge>`. */
  badges?: ReactNode;
  /** The row's mark, at the end of its last line under the time: a mention `<Badge>`, "in 10 min" before a meeting. It takes the unread dot's place; screen readers still hear `unreadLabel`. Words show small and muted, like the time. */
  mark?: ReactNode;
  /** The avatar: a picture's URL, or an element to show instead, such as an `<Avatar>` with the person's presence. Without it the avatar shows the title's initials; `false` hides the avatar. */
  avatar?: string | ReactElement | false | undefined;
  /** A group chat's members: the row's avatar is the group, drawn from their pictures or initials as `<Avatar members>` draws it, at the list's size. Screen readers hear who is in it after the title. */
  members?: readonly AvatarMember[] | undefined;
  /** The `id` of the section in `sections` the row shows under. Rows without a section come first, before the headers. */
  section?: string | undefined;
  /** The row's own menu, as `Menu` entries: what a right-click, a long press, Shift+F10 or the Menu key on the row opens, such as Mark as read, Pin and Mute. */
  menu?: readonly MenuEntry[] | undefined;
  /** The row's quick actions, such as Archive, Delete and Flag: icon buttons with names (`<Button variant="plain" size="sm" aria-label="Archive">`). */
  actions?: ReactNode;
}
interface ConversationListReorderMessages {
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
interface ConversationListSection {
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
  /** The header's menu, opened as a row's is: a right-click, a long press, Shift+F10 or the Menu key on the header, or its "…" button. Pressing the header itself still opens and closes the section. A header without one is unchanged. */
  menu?: readonly MenuEntry[] | undefined;
  /** Whether the person can move this section among the other reorderable sections: by dragging its header with a pointer, by its grip button (Space picks it up, the arrow keys move it, Space drops it, Escape puts it back), or with Alt+Up and Alt+Down on the header. */
  reorderable?: boolean | undefined;
  /** Whether a row dragged with a mouse can be dropped into this section, on its header or any of its rows, when the list has `onItemMove`. A row's own section never takes it. Mark the sections the person files conversations in. */
  acceptsItems?: boolean | undefined;
}
interface ConversationListSectionMove {
  id: string;
  from: number;
  to: number;
}
interface ConversationListTextTitle {
  /** The conversation's name: a person, a group or a topic. The avatar's initials come from it. */
  title: string;
  /** The name screen readers hear in place of `title`, and the avatar's initials come from. @default the title */
  name?: string | undefined;
}
interface MenuCheckboxEntry {
  type: "checkbox";
  label: string;
  checked?: boolean | undefined;
  defaultChecked?: boolean | undefined;
  onCheckedChange?: ((checked: boolean) => void) | undefined;
  shortcut?: MenuShortcut | undefined;
  disabled?: boolean | undefined;
  /** The id of the agent action it performs, set as `data-ax-action` on it, as on an item. */
  axAction?: string | undefined;
}
type MenuEntry =
  | MenuItemEntry
  | MenuCheckboxEntry
  | MenuRadioEntry
  | MenuGroupEntry
  | MenuSubmenuEntry
  | { type: "separator" };
interface MenuGroupEntry {
  type: "group";
  label: string;
  items: readonly MenuEntry[];
}
interface MenuItemEntry {
  type?: "item" | undefined;
  /** The item's text. */
  label: string;
  /** An icon before the text, as a `MenuItem` shows one in its children: an `<svg>` drawn at 16px in the item's color. It is decoration: screen readers hear the label alone. */
  icon?: ReactNode;
  /** Runs when the item is chosen, by click, tap or Enter. The menu then closes. */
  onClick?: (() => void) | undefined;
  /** Makes the item a link, through `OuroProvider`'s router link for an internal path. */
  href?: string | undefined;
  /** The keys of the item's shortcut, shown at its end: `["mod", "e"]`. It does not bind them. */
  shortcut?: MenuShortcut | undefined;
  /** `"destructive"` for an action that deletes or cannot be undone. */
  tone?: "destructive" | undefined;
  /** Shown, but cannot be chosen. */
  disabled?: boolean | undefined;
  /** Why the item can't be chosen now, as `MenuItem`'s `disabledReason`: the item stays reachable with the arrow keys, shows the reason as its tooltip and description, and choosing it does nothing and leaves the menu open. */
  disabledReason?: string | undefined;
  /** The id of the agent action this item performs, set as `data-ax-action` on it, so the component that declares the action finds its control: `axAction: "mute"`. */
  axAction?: string | undefined;
}
interface MenuRadioEntry {
  type: "radio";
  /** Names the group: "Sort by". */
  label?: string | undefined;
  value?: string | undefined;
  defaultValue?: string | undefined;
  onValueChange?: ((value: string) => void) | undefined;
  options: ReadonlyArray<{ value: string; label: string; shortcut?: MenuShortcut | undefined; disabled?: boolean | undefined }>;
}
type MenuShortcut = readonly string[];
interface MenuSubmenuEntry {
  type: "submenu";
  label: string;
  items: readonly MenuEntry[];
  /** An icon before the label, as an item's `icon`, so the words line up with the items beside it: an `<svg>` drawn at 16px in the item's color, which screen readers skip. */
  icon?: ReactNode;
  disabled?: boolean | undefined;
  /** The text of the item that goes back from the submenu in the phone sheet. Default "Back". */
  backLabel?: string | undefined;
}
```

# ConversationListSectionHeader

A section header drawn as ConversationList's own, for a section whose content is not rows: it has the size, weight, indent and press of the headers inside the list, so the list's headers match. It opens and closes what follows it; the app draws that content and keeps the state.

```tsx
import { ConversationListSectionHeader } from "@/components/ouro/conversation-list/conversation-list";

<ConversationListSectionHeader title="Skimming" note="3 teams" open={open} onOpenChange={setOpen} />
```

- Use ConversationList's own `sections` instead when its rows are the content.

Props (* is required):
- controls: string. The `id` of the content the header opens and closes.
- note: ReactNode. A quieter line after the title: a count, or what the section holds.
- onOpenChange*: (open: boolean) => void. Called with whether the section is now open, when the header is pressed.
- open*: boolean. Whether the section below shows its content.
- title*: ReactNode. The header's words: "Skimming", "Quiet". They also name the section for screen readers.
