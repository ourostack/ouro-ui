# ChatHeader

Generated from the source beside it and installed with it, so the two match.

The bar above an open chat: who it is with, and what you can do there. A one-to-one chat shows the person's avatar with their presence dot, their name and what the dot says. A group chat shows the group's avatar, drawn from its members as Avatar's `members` draws it, its name, "Captain Nemo and 3 others", and a button with the member count that opens the member list. The title is a heading (`<h2>` by default), so screen readers can jump to the chat; `actions` holds the chat's own buttons, such as a call, and `onBack` adds a back button for phones.

```tsx
import { ChatHeader } from "@/components/ouro/chat-header/chat-header";

<ChatHeader title="The whole crew" members={crew.map((person) => ({ name: person.name, src: person.photoUrl, presence: person.presence, presenceLabel: person.status }))} />
<ChatHeader title="Ana Lind" members={[{ name: "Ana Lind", src: ana.photoUrl, presence: "busy", presenceLabel: "In a meeting" }]} onBack={() => setOpenId(null)} />
```

- Use `PageHeader` instead for the top of a page that is not a chat, and `ThreadRail`'s own header for a thread.

Props (* is required):
- actions: ReactNode. Buttons at the end of the header, such as a call button or a menu.
- avatar: string. The group's own picture, in place of its members' faces once it loads. Read only for a group chat.
- avatarMembers: readonly AvatarMember[]. The faces drawn in a group chat's avatar, when they should differ from `members`, which still sets the roster's order, the count and the names in the member list. An empty list draws `members`. Read only for a group chat.
- backLabel: string = "Back". What screen readers hear for the back button, for other languages.
- className: string. Layout only: margins, padding, width (`px-4 py-2`). Appearance classes warn in development.
- level: 1 | 2 | 3 | 4 = 2. The title's heading level: `2` in a page that has its own `<h1>`, `1` when the chat is the page, and `3` or `4` for a chat inside a section with its own heading.
- members*: readonly ChatMember[]. Who the chat is with, not counting the reader. One member makes a one-to-one chat: their avatar with their presence dot, and what the dot says under the title.
- membersLabel: ((count: number) => string) = (count) => `${count} members`. What screen readers hear for the member list's button, from the count, for other languages.
- membersTitle: string = "Members". The member list's title, for other languages.
- onBack: ((event: MouseEvent<HTMLButtonElement>) => void). Shows a back button at the start, for a phone layout where the chat covers the list of chats. It is called when the button is pressed.
- othersLabel: ((names: readonly string[]) => string) = the first name, then "and" the second, or the rest's count ("Captain Nemo and 3 others"). The line under a group chat's title, from its members' names, for other languages.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- size: "sm" | "md" = "md". The avatar's size: `"md"` for a header of its own, `"sm"` for a compact floating bar.
- subtitle: ReactNode. The line under the title, in place of the presence or "Captain Nemo and 3 others", such as "Ned Land is writing…".
- title*: string. The chat's name: the person's name in a one-to-one chat, the group's in a group chat. It is the header's heading.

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
type AvatarPresence =
  | "available"
  | "busy"
  | "away"
  | "do-not-disturb"
  | "offline"
  | "out-of-office"
  | "available-out-of-office"
  | "busy-out-of-office"
  | "do-not-disturb-out-of-office"
  | "unknown";
interface ChatHeaderOwnProps {
  /** The chat's name: the person's name in a one-to-one chat, the group's in a group chat. It is the header's heading. */
  title: string;
  /** Who the chat is with, not counting the reader. One member makes a one-to-one chat: their avatar with their presence dot, and what the dot says under the title. */
  members: readonly ChatMember[];
  /** The faces drawn in a group chat's avatar, when they should differ from `members`, which still sets the roster's order, the count and the names in the member list. An empty list draws `members`. Read only for a group chat. */
  avatarMembers?: readonly AvatarMember[] | undefined;
  /** The group's own picture, in place of its members' faces once it loads. Read only for a group chat. */
  avatar?: string | undefined;
  /** The avatar's size: `"md"` for a header of its own, `"sm"` for a compact floating bar. @default "md" */
  size?: "sm" | "md" | undefined;
  /** The line under the title, in place of the presence or "Captain Nemo and 3 others", such as "Ned Land is writing…". */
  subtitle?: ReactNode;
  /** Buttons at the end of the header, such as a call button or a menu. */
  actions?: ReactNode;
  /** Shows a back button at the start, for a phone layout where the chat covers the list of chats. It is called when the button is pressed. */
  onBack?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
  /** What screen readers hear for the back button, for other languages. @default "Back" */
  backLabel?: string | undefined;
  /** The title's heading level: `2` in a page that has its own `<h1>`, `1` when the chat is the page, and `3` or `4` for a chat inside a section with its own heading. @default 2 */
  level?: 1 | 2 | 3 | 4 | undefined;
  /** The line under a group chat's title, from its members' names, for other languages. @default the first name, then "and" the second, or the rest's count ("Captain Nemo and 3 others") */
  othersLabel?: ((names: readonly string[]) => string) | undefined;
  /** What screen readers hear for the member list's button, from the count, for other languages. @default (count) => `${count} members` */
  membersLabel?: ((count: number) => string) | undefined;
  /** The member list's title, for other languages. @default "Members" */
  membersTitle?: string | undefined;
  /** Layout only: margins, padding, width (`px-4 py-2`). Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;
}
type ChatHeaderProps = Omit<HTMLAttributes<HTMLDivElement>, keyof ChatHeaderOwnProps> & ChatHeaderOwnProps;
type ChatMember = AvatarMember & {
  /** A short line under their name in the member list, such as their role ("the harpooner"). */
  note?: string | undefined;
} & (ChatMemberPresence | ChatMemberNoPresence);
interface ChatMemberNoPresence {
  /** Leave it out for no dot; pass it with `presenceLabel` to show one. */
  presence?: undefined;
  /** Read only with `presence`. */
  presenceLabel?: string | undefined;
}
interface ChatMemberPresence {
  /** Their presence, as a dot on their avatar in a one-to-one chat's header and in the member list. */
  presence: AvatarPresence;
  /** What the dot says ("In a meeting"): a one-to-one chat's header shows it under the title. Required with `presence`, so no dot is silent. */
  presenceLabel: string;
}
```
