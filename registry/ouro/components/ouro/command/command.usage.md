# Command

Generated from the source beside it and installed with it, so the two match.

A command palette: a searchable list of every action in the app, in a dialog. Typing filters the commands by label and keywords (ignoring case and accents, and forgiving one slip in a word of four letters or more: "dialg" finds Dialog). Within each group, the commands whose label starts with the search come first, then those that hold it, then those a slip away. The arrow keys move the highlight, and Enter runs the highlighted command. Commands come in labelled groups and show their shortcuts with `Kbd`; when nothing matches it says so.

```tsx
import { Command } from "@/components/ouro/command/command";

const [open, setOpen] = useCommandShortcut("mod+k");
<Command
  title="Command palette"
  open={open}
  onOpenChange={setOpen}
  items={[
    { label: "Recipes", items: [{ label: "New recipe", onSelect: create, shortcut: ["mod", "n"] }] },
    { label: "Switch theme", onSelect: toggleTheme, keywords: ["dark mode"] },
  ]}
/>

// A palette that jumps to any chat, with each person's avatar and what is unread.
<Command
  title="Go to a chat"
  open={open}
  onOpenChange={setOpen}
  items={chats.map((chat) => ({
    label: chat.name,
    onSelect: () => openChat(chat.id),
    avatar: <Avatar name={chat.name} src={chat.picture} alt="" size="xs" idForColor={chat.id} />,
    unread: chat.unread > 0,
    mark: chat.unread > 0 && <Badge>{chat.unread}</Badge>,
  }))}
/>
```

- Use `Menu` instead for the few actions on one thing, and `Combobox` to pick a value for a form.

Open it with `trigger`, or control it with `open` and `onOpenChange`, usually from `useCommandShortcut`, which opens it on ⌘K (Ctrl+K elsewhere): `import { useCommandShortcut } from "@/lib/ouro/use-command-shortcut"`.

Props (* is required):
- className: string. Layout only, applied to the dialog panel: margins (`mt-8`). Appearance classes warn in development.
- closeLabel: string = "Close". The label of the close button, so screen-reader users on phones (who have no Escape key) can always close the palette.
- empty: ReactNode. Content for the empty state in place of `emptyLabel`, such as a picture with words: `empty={<Empty icon={<SearchIcon />} title="Nothing matches" />}`. While `loading`, the loading line still shows under it.
- emptyLabel: string = "No results". What shows when nothing matches the search.
- highlightMatches: boolean. Marks the words of the search in each command's label and description, with the theme's colours (the system's mark colours under forced colours). The commands' names stay their plain text.
- items*: readonly CommandEntry[]. The commands: groups (`{ label: "Recipes", items: [...] }`), single commands, or both.
- keepMounted: boolean = false. Keeps the dialog and its rows mounted while closed, hidden (no `dialog` role, nothing focusable), so opening only shows them: for a palette with many rows that a shortcut opens often.
- loading: boolean. Whether results are on their way: shows `loadingLabel` beside the input, or under the empty state while nothing matches yet ("No chats by that name." over "Searching the directory…"), and announces it politely for the first load of each opening (not again while typing goes on).
- loadingDelay: number = 0. How long `loading` runs before the loading line shows, in milliseconds: a quick answer arrives before the line would show. The list holds its height, and screen readers hear the search, from the start of `loading` either way.
- loadingLabel: string = "Searching…". What shows, and is announced, while `loading`.
- onQueryChange: ((query: string, context: { signal: AbortSignal }) => void). For results from a server: called with the search text on every change, and with the current text (`""` at each opening) whenever the palette opens or swaps between dialog and sheet.
- placeholder: string = `${searchLabel}…` when `searchLabel` is given, else "Type a command or search…". The search input's placeholder.
- recents: readonly CommandRecent[]. A recents layout: one row of chips under the search while it is empty, for the few places a person goes back to.
- recentsLabel: string = "Recent". The recents row's name for screen readers.
- resultsLabel: ((count: number) => string) = (count) => count === 1 ? "1 result" : `${count} results`. What screen readers hear, politely and once, when the results for what was typed have settled (not while `loading`, and not for an empty search, whose list is the palette's own).
- searchDivider: "always" | "focus" = "always". When the hairline under the search field shows. `"always"` draws it at rest and in the ring colour while the input has keyboard focus; `"focus"` draws it only while the input has keyboard focus.
- searchLabel: string = "Search commands". The search input's label for screen readers.
- showTitle: boolean. Shows `title` above the search input instead of hiding it for screen readers only, for a one-off palette that needs to say what it is for. Omit it for an ordinary command palette, where the placeholder alone is enough.
- title*: string. Names the palette for screen readers; it is shown only with `showTitle`. It is always required.
- unreadLabel: string = "Unread". What screen readers hear after an `unread` command's label, for other languages.

And the props of exactly one of these; mixing them is a type error.

Controlled. A controlled Command palette, usually opened by `useCommandShortcut`.
- onOpenChange*: (open: boolean) => void. Called with `false` when the user closes the palette (Escape, outside press, swipe), and when a command runs.
- open*: boolean. Whether the palette is open. After a key press or a click it focuses the search input, in the dialog and in the phone sheet alike; after a touch or pen tap it focuses itself, so no software keyboard pops up.

With trigger. An uncontrolled Command palette: `trigger` opens it.
- trigger*: ReactElement. The element that opens the palette, usually a Button: `trigger={<Button>Search</Button>}`.

```ts
type CommandEntry = CommandItem | CommandGroup;
interface CommandGroup {
  /** The group's heading: "Recipes". */
  label: string;
  /** The group's commands. */
  items: readonly CommandItem[];
  /** Shows every row of the group whatever the search is, as if each row had `alwaysShown`: a "Go to" group, `{ label: "Go to", items: [{ label: jumpLabel, onSelect: jump }], alwaysShown: true }`. Its label still shows. */
  alwaysShown?: boolean | undefined;
  /** Not a prop. A group shown whatever the search is says `alwaysShown`: `{ label: "Go to", items, alwaysShown: true }`. */
  forceMount?: CommandItem["forceMount"];
}
interface CommandItem {
  /** The command's text, which the search matches and screen readers hear. */
  label: string;
  /** What the row shows in place of `label`, when plain text cannot draw it: a chat's name with its emoji as pictures (`<EmojiText text={chat.name} catalogue={catalogue} />`). */
  labelContent?: ReactNode;
  /** Runs the command. The palette closes first. */
  onSelect: () => void;
  /** What tells this command apart from the others, when results change around it: the highlight stays on the command with the same value. Give one when two commands can share a label. @default its label */
  value?: string | undefined;
  /** Whether closing the palette after this command runs puts focus back where it was (the trigger). `false` leaves focus where `onSelect` puts it, as a command that opens a conversation and focuses its messages does. @default true, or false for a command that `navigates` */
  restoreFocus?: boolean | undefined;
  /** This command takes the person somewhere: it opens a conversation, a page or a record. @default false */
  navigates?: boolean | undefined;
  /** A second line under the label, such as a snippet of a message, which the search matches too. */
  description?: string | undefined;
  /** Where to mark the label and the description, as `[start, end]` ranges of each, such as the matches a server found. With these, `highlightMatches` marks nothing else on this command. */
  highlight?: { label?: readonly TextRange[] | undefined; description?: readonly TextRange[] | undefined } | undefined;
  /** More words the search matches, which never show: `keywords: ["dark mode"]`. */
  keywords?: readonly string[] | undefined;
  /** The keys of the command's shortcut, shown at its end with `Kbd`: `["mod", "n"]`. It does not bind them. */
  shortcut?: readonly string[] | undefined;
  /** A picture before the label, for a person, a chat or a team: a URL, shown in an `<Avatar>` named by the label, or an element to show instead, such as `<Avatar name={person.name} alt="" size="xs" idForColor={person.id} />` for initials in the person's color or a presence dot. */
  avatar?: string | ReactElement | undefined;
  /** A small icon before the label, in the muted color: a gear for settings, a page for a document. It takes an extra-small avatar's width, so labels line up in a palette that mixes the two. */
  icon?: ReactNode;
  /** Something new waits there, as in a chat with unread messages: the label is bold, a dot ends the row, and screen readers hear `unreadLabel` after the label. */
  unread?: boolean | undefined;
  /** Something small at the end of the row, before the shortcut: an unread count's `<Badge>`, or words such as "Draft", which show small and muted. It takes the unread dot's place; screen readers still hear `unreadLabel`. */
  mark?: ReactNode;
  /** Listed, but cannot be run. */
  disabled?: boolean | undefined;
  /** Shown whatever the search is, after the commands that match: a row that acts on the words typed, such as a "Jump to" row, `{ label: jumpLabel, onSelect: jump, alwaysShown: true }`. */
  alwaysShown?: boolean | undefined;
}
interface CommandRecent {
  /** The chip's text, which screen readers hear. */
  label: string;
  /** What the chip shows in place of `label`, as a command's `labelContent`: a chat's name with its emoji as pictures. `label` stays the chip's name for screen readers. */
  labelContent?: ReactNode;
  /** A small picture before the label. */
  icon?: ReactNode;
  /** Runs when the chip is pressed. The palette closes first. */
  onSelect: () => void;
  /** Whether closing the palette after this chip runs puts focus back where it was, as a command's `restoreFocus`. @default true, or false for a chip that `navigates` */
  restoreFocus?: boolean | undefined;
  /** This chip takes the person somewhere, as a command that `navigates`: closing the palette leaves focus where the destination put it, never back on the trigger. A recent place usually does. @default false */
  navigates?: boolean | undefined;
}
type TextRange = readonly [start: number, end: number];
```
