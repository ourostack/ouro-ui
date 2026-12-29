# Message

Generated from the source beside it and installed with it, so the two match.

One message in a chat: who wrote it, their avatar and what they wrote, with any attachments under it. `role` places and colors it: the user's own messages at the end in the primary color, the assistant's at the start, the app's `system` notes centered. `streaming` marks a reply still being written. `variant` lays it out for a chat between people (`chat`), a channel post (`post`) or a reply in a thread (`reply`), with the time beside the name, `continued` runs, a `footer` for reactions and an action bar.

```tsx
import { Message } from "@/components/ouro/message/message";

<Message role="user" name={user.name} avatar={user.photoUrl}>How long do I rest the dough?</Message>
<Message role="assistant" name="Ouro" streaming={!reply.done}>{reply.text}</Message>
<Message variant="chat" role="assistant" name="Grace" time="9:41 AM" footer={<ReactionBar reactions={reactions} />} actions={[{ key: "reply", label: "Reply", icon: <ReplyIcon />, onClick: reply }]}>Lunch?</Message>
<Message variant="post" role="assistant" name="Grace" time="9:41 AM" subject="Launch plan" thread={<ThreadSummary count={2} onOpen={open} />}>Notes inside.</Message>
```

- Use `Alert` instead for a notice that is not part of a conversation, and `toast()` for a passing confirmation.

Use it inside `MessageList`, which keeps the newest message in view and announces new ones.

Props (* is required):
- actions: readonly MessageAction[]. The message's actions, as icon buttons with tooltips in a small bar at the bubble's top end (`actionsPlacement`) or over a post's top end.
- actionsLabel: string = "Message actions". What screen readers hear for the action bar, for other languages.
- actionsMenuLabel: string = `Message actions for ${name}`. What screen readers hear for the menu a `MessageList` opens for the message.
- actionsPlacement: "corner" | "beside" = "beside" on a `reply`, "corner" on a `chat`. Where the action bar sits on a `chat` or `reply` message.
- attachments: ReactNode. Files and pictures sent with the message, shown under it: `<Attachment>` elements, and pictures as `<Lightbox layout="mosaic">`, which keeps them to a chat's size and opens them full size.
- avatar: string | false | ReactElement. The author's picture URL. Without it the avatar shows initials; `false` shows no avatar. For the author's presence, pass `presence`.
- bubble: "filled" | "raised" = "filled" on a `chat` message; unboxed on a `reply`. How a `chat` message's bubble looks.
- children: ReactNode. The message: text, or rich content such as a list or a code block.
- className: string. Layout only: margins (`mt-4`). Appearance classes warn in development; the colors follow `role`.
- context: ReactNode. A short line above the message, before its quote and its text, saying where the message stands, such as "Replied in thread" over the message it replied to. Screen readers hear it first in the message's content, before the quote.
- continued: boolean. The message follows one from the same author: no avatar and no name line, so a run of messages reads as one. Screen readers still hear the name and time, and keyboard focus shows the time in a tooltip by the bubble.
- dateTime: string. The same moment for machines, as an ISO date (`2026-05-01T09:41`): the `<time>` element's `dateTime`.
- deleteLabel: string = "Delete". The name of a `failed` message's delete button, for other languages.
- failed: MessageFailed | false. The message did not send, and what the person can do about it: `{ onRetry, onDelete }`.
- failedLabel: string = "Not sent". What the marker under a `failed` message says, for other languages.
- fillsMeasure: boolean. Whether a chat bubble holds a code block or table, which takes the whole measure. Pass it when your data already knows, and the bubble skips the CSS `:has()` check for one; leave it out and the bubble looks for itself.
- footer: ReactNode. Under the message: its reactions (`<ReactionBar>`) and "Edited".
- menu: readonly MenuEntry[]. More actions, in a menu that opens from the last button in the action bar: the same entries as Menu's `items`, each with an optional `icon` before its label and its `shortcut` at its end. The bar stays while the menu is open.
- menuLabel: string = "More actions". The menu button's name, for other languages.
- name*: string | null. The author's name. Screen readers hear it before the message, and the avatar's initials come from it. Required, so every message says who wrote it. The user's own name is read but not shown.
- nameContent: ReactNode. What shows as the author's name in place of `name`, when plain text cannot draw it: their name with its emoji as pictures (`<EmojiText text={person.name} catalogue={catalogue} />`).
- nameLoadingLabel: string = "Name loading". What screen readers hear while `name` is `null`, for other languages.
- nameTag: string. A quiet tag after the author's name, such as "AI agent" for an agent or "Guest": small and muted beside the name, not a badge, and read after it ("Halden, AI agent").
- pending: boolean. The person sent it and the app has not heard back yet.
- pendingLabel: string = "Sending". What screen readers hear for a `pending` message, for other languages.
- pendingSince: number. When the pending send started, as `Date.now()` gave it.
- quickReactions: readonly MessageAction[]. Reactions at the top of the message's menu, as a row of emoji: each an action whose `icon` is the emoji and whose `label` names it ("Like"). Left and right move along the row.
- quickReactionsLabel: string = "Reactions". What screen readers hear for the row of reactions in the menu, for other languages.
- quote: MessageQuote. The message this one replies to, at the top of the bubble or post, above the text: a bar, the author and a line of what they wrote, drawn with no box. Screen readers hear it first, as "Reply to Ana, Mar 3: …".
- ref: Ref<HTMLElement>. Reaches the rendered element.
- retryLabel: string = "Retry". The name of a `failed` message's retry button, for other languages.
- role*: "user" | "assistant" | "system". Who wrote it. `user` is the person using the app: their messages sit at the end, in the primary color. `assistant` is anyone else, such as an agent, at the start. `system` is the app's own note ("Ana joined"), centered and quiet.
- sentLabel: string = "Sent". What screen readers hear once a `pending` message is confirmed, for other languages. The sender hears Sent when the send is confirmed, or the failed label when it fails, and these words are not the message's own.
- statusMark: ReactNode. A small mark seated against the user's own bubble, at its bottom end corner: for example whether the message was delivered or seen.
- streaming: boolean. The reply is still being written. The message is `aria-busy`, an empty one shows a typing indicator, and `MessageList` announces it once, when streaming ends.
- streamingLabel: string = "Writing". What screen readers hear for the typing indicator, for other languages.
- subject: ReactNode. A post's subject, in semibold above its text, a size larger than the text with a mouse or on a touch screen, its lines balanced. `post` only.
- thread: ReactNode. Under a post, or a message in a channel without threads: its thread, as a `<ThreadSummary>`.
- time: string. When it was written, already formatted for the reader ("9:41 AM"), shown after the name. Format it in the browser after hydration, so the server and the reader's clock agree.
- variant: "default" | "chat" | "post" | "reply" = "default". How the message is laid out. `default` suits a conversation with an assistant.

And the props of at most one of these; mixing them is a type error.

With presence and presenceLabel:
- presence*: "offline" | "available" | "busy" | "away" | "do-not-disturb" | "out-of-office" | "available-out-of-office" | "busy-out-of-office" | "do-not-disturb-out-of-office" | "unknown". The author's presence, as Avatar's dot on the avatar's lower end corner: available, busy, away, do not disturb, offline or out of office (alone, or with available, busy or do not disturb), each in its own shape and tone.
- presenceLabel*: string. What the dot says, such as "Busy" or "In a meeting". Screen readers hear it on the avatar, as Avatar reads a presence beside a written name. Required with `presence`, so no dot is silent.

With presenceLabel:
- presenceLabel: string. Read only with `presence`.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.

```ts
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
interface MessageAction {
  /** Identifies the action among the message's actions ("reply"). */
  key: string;
  /** The button's name, which its tooltip shows too: "Reply". */
  label: string;
  /** What the button shows: an icon element (`<ReplyIcon />`) or an emoji. Screen readers hear `label` instead. */
  icon: ReactNode;
  /** Runs when the action is pressed. */
  onClick: (event: MouseEvent<HTMLElement>) => void;
  /** Shown, but cannot be pressed: an action the app has turned off for now. */
  disabled?: boolean | undefined;
  /** The keys that run it, as `Kbd` takes them (`["1"]`), shown after its name in its tooltip and under its emoji in the menu's row of reactions, and given to screen readers. It only shows the keys; bind them in your app. */
  shortcut?: MenuShortcut | undefined;
}
type MessageActionsPlacement = "corner" | "beside";
type MessageBubble = "filled" | "raised";
interface MessageFailed {
  /** Sends the message again. Required, so a message that did not send always offers another try. */
  onRetry: () => void;
  /** Deletes the message that did not send. Leave it out to offer Retry alone. */
  onDelete?: (() => void) | undefined;
}
interface MessageNoPresenceProps {
  /** Leave it out for no dot; pass it with `presenceLabel` to show one. */
  presence?: undefined;
  /** Read only with `presence`. */
  presenceLabel?: string | undefined;
}
interface MessageOwnProps {
  /** Who wrote it. `user` is the person using the app: their messages sit at the end, in the primary color. `assistant` is anyone else, such as an agent, at the start. `system` is the app's own note ("Ana joined"), centered and quiet. */
  role: MessageRole;
  /** How the message is laid out. `default` suits a conversation with an assistant. @default "default" */
  variant?: MessageVariant | undefined;
  /** How a `chat` message's bubble looks. @default "filled" on a `chat` message; unboxed on a `reply` */
  bubble?: MessageBubble | undefined;
  /** The author's name. Screen readers hear it before the message, and the avatar's initials come from it. Required, so every message says who wrote it. The user's own name is read but not shown. */
  name: string | null;
  /** What screen readers hear while `name` is `null`, for other languages. @default "Name loading" */
  nameLoadingLabel?: string | undefined;
  /** What shows as the author's name in place of `name`, when plain text cannot draw it: their name with its emoji as pictures (`<EmojiText text={person.name} catalogue={catalogue} />`). */
  nameContent?: ReactNode;
  /** A quiet tag after the author's name, such as "AI agent" for an agent or "Guest": small and muted beside the name, not a badge, and read after it ("Halden, AI agent"). */
  nameTag?: string | undefined;
  /** The author's picture URL. Without it the avatar shows initials; `false` shows no avatar. For the author's presence, pass `presence`. */
  avatar?: string | false | ReactElement | undefined;
  /** When it was written, already formatted for the reader ("9:41 AM"), shown after the name. Format it in the browser after hydration, so the server and the reader's clock agree. */
  time?: string | undefined;
  /** The same moment for machines, as an ISO date (`2026-05-01T09:41`): the `<time>` element's `dateTime`. */
  dateTime?: string | undefined;
  /** The message follows one from the same author: no avatar and no name line, so a run of messages reads as one. Screen readers still hear the name and time, and keyboard focus shows the time in a tooltip by the bubble. */
  continued?: boolean | undefined;
  /** A post's subject, in semibold above its text, a size larger than the text with a mouse or on a touch screen, its lines balanced. `post` only. */
  subject?: ReactNode;
  /** The message: text, or rich content such as a list or a code block. */
  children?: ReactNode;
  /** A short line above the message, before its quote and its text, saying where the message stands, such as "Replied in thread" over the message it replied to. Screen readers hear it first in the message's content, before the quote. */
  context?: ReactNode | undefined;
  /** The message this one replies to, at the top of the bubble or post, above the text: a bar, the author and a line of what they wrote, drawn with no box. Screen readers hear it first, as "Reply to Ana, Mar 3: …". */
  quote?: MessageQuote | undefined;
  /** Files and pictures sent with the message, shown under it: `<Attachment>` elements, and pictures as `<Lightbox layout="mosaic">`, which keeps them to a chat's size and opens them full size. */
  attachments?: ReactNode;
  /** Under the message: its reactions (`<ReactionBar>`) and "Edited". */
  footer?: ReactNode;
  /** A small mark seated against the user's own bubble, at its bottom end corner: for example whether the message was delivered or seen. */
  statusMark?: ReactNode | undefined;
  /** Under a post, or a message in a channel without threads: its thread, as a `<ThreadSummary>`. */
  thread?: ReactNode;
  /** The message's actions, as icon buttons with tooltips in a small bar at the bubble's top end (`actionsPlacement`) or over a post's top end. */
  actions?: readonly MessageAction[] | undefined;
  /** Where the action bar sits on a `chat` or `reply` message. @default "beside" on a `reply`, "corner" on a `chat` */
  actionsPlacement?: MessageActionsPlacement | undefined;
  /** More actions, in a menu that opens from the last button in the action bar: the same entries as Menu's `items`, each with an optional `icon` before its label and its `shortcut` at its end. The bar stays while the menu is open. */
  menu?: readonly MenuEntry[] | undefined;
  /** Reactions at the top of the message's menu, as a row of emoji: each an action whose `icon` is the emoji and whose `label` names it ("Like"). Left and right move along the row. */
  quickReactions?: readonly MessageAction[] | undefined;
  /** What screen readers hear for the row of reactions in the menu, for other languages. @default "Reactions" */
  quickReactionsLabel?: string | undefined;
  /** What screen readers hear for the action bar, for other languages. @default "Message actions" */
  actionsLabel?: string | undefined;
  /** What screen readers hear for the menu a `MessageList` opens for the message. @default `Message actions for ${name}` */
  actionsMenuLabel?: string | undefined;
  /** The menu button's name, for other languages. @default "More actions" */
  menuLabel?: string | undefined;
  /** The reply is still being written. The message is `aria-busy`, an empty one shows a typing indicator, and `MessageList` announces it once, when streaming ends. */
  streaming?: boolean | undefined;
  /** What screen readers hear for the typing indicator, for other languages. @default "Writing" */
  streamingLabel?: string | undefined;
  /** The message did not send, and what the person can do about it: `{ onRetry, onDelete }`. */
  failed?: MessageFailed | false | undefined;
  /** The person sent it and the app has not heard back yet. */
  pending?: boolean | undefined;
  /** When the pending send started, as `Date.now()` gave it. */
  pendingSince?: number | undefined;
  /** What screen readers hear for a `pending` message, for other languages. @default "Sending" */
  pendingLabel?: string | undefined;
  /** What the marker under a `failed` message says, for other languages. @default "Not sent" */
  failedLabel?: string | undefined;
  /** What screen readers hear once a `pending` message is confirmed, for other languages. The sender hears Sent when the send is confirmed, or the failed label when it fails, and these words are not the message's own. @default "Sent" */
  sentLabel?: string | undefined;
  /** The name of a `failed` message's retry button, for other languages. @default "Retry" */
  retryLabel?: string | undefined;
  /** The name of a `failed` message's delete button, for other languages. @default "Delete" */
  deleteLabel?: string | undefined;
  /** Whether a chat bubble holds a code block or table, which takes the whole measure. Pass it when your data already knows, and the bubble skips the CSS `:has()` check for one; leave it out and the bubble looks for itself. */
  fillsMeasure?: boolean | undefined;
  /** Layout only: margins (`mt-4`). Appearance classes warn in development; the colors follow `role`. */
  className?: string | undefined;
  ref?: Ref<HTMLElement> | undefined;
}
interface MessagePresenceProps {
  /** The author's presence, as Avatar's dot on the avatar's lower end corner: available, busy, away, do not disturb, offline or out of office (alone, or with available, busy or do not disturb), each in its own shape and tone. */
  presence: AvatarPresence;
  /** What the dot says, such as "Busy" or "In a meeting". Screen readers hear it on the avatar, as Avatar reads a presence beside a written name. Required with `presence`, so no dot is silent. */
  presenceLabel: string;
}
type MessageProps = Omit<HTMLAttributes<HTMLElement>, keyof MessageOwnProps | "content" | "presence" | "presenceLabel"> &
  MessageOwnProps &
  (MessagePresenceProps | MessageNoPresenceProps);
interface MessageQuote {
  /** Who wrote the quoted message: "Ana Lind", or "You". */
  author: string;
  /** What they wrote, or its start. One line shows, cut with an ellipsis. */
  excerpt: string;
  /** The author's picture, before the name: an `Avatar` element, `<Avatar name="Ana" src={url} alt="" size="xs" />`. */
  avatar?: ReactElement | undefined;
  /** Where the whole quote goes. With `onOpen`, an ordinary click or Enter opens it in place; modifier and middle clicks keep the browser's link navigation. Without a callback, it navigates normally. */
  href?: string | undefined;
  /** Shows the quoted message, as by scrolling to it. Without `href`, makes the quote a button. Takes precedence over `onActivate`. */
  onOpen?: (() => void) | undefined;
  /** Compatibility name for `onOpen`; use `onOpen` in new code. */
  onActivate?: (() => void) | undefined;
  /** When the quoted message was sent, a `Date`, an ISO string or milliseconds. Drawn after the author as a date in the reader's language and time zone, and read as "Reply to Ana, Mar 3". Use `atText` for the app's own wording. */
  at?: Date | string | number | undefined;
  /** The app's own wording for the day of `at` ("Yesterday"), drawn in a `<time dateTime>` in place of the date. Needs `at`. */
  atText?: string | undefined;
  /** Context above the quote, such as "Replied in thread: " and a `Link` or `Button` with the thread's title. It is outside the quote, so the link is its own control even when the quote has `href` or `onOpen`. */
  context?: ReactNode | undefined;
  /** What screen readers hear in place of "Reply to" and the author's name, before the excerpt. @default `Reply to ${author}, ${day}` */
  label?: string | undefined;
}
type MessageRole = "user" | "assistant" | "system";
type MessageVariant = "default" | "chat" | "post" | "reply";
```
