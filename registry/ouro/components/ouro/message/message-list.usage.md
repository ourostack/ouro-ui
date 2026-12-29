# MessageList

Generated from the source beside it and installed with it, so the two match.

A conversation: `Message`s in a scrolling, labeled region that opens at the newest one. A short conversation sits at the region's bottom, by the composer under it, as in a chat app; put what starts it (who it is with, a way to older history) first among the children, and it sits right above the first message. While the reader is at the bottom it follows new messages and streaming text; once they scroll up, nothing moves their view, and a "Jump to latest" button appears.

```tsx
import { MessageList } from "@/components/ouro/message/message-list";

<MessageList label="Conversation with Ouro" className="h-96">
  {messages.map((message) => (
    <Message key={message.id} role={message.role} name={message.author} streaming={message.streaming}>
      {message.text}
    </Message>
  ))}
</MessageList>
<MessageList
  label="Team chat"
  className="flex-1"
  onMessageKeyDown={(message, event) => {
    const reaction = quickReactions[Number(event.key) - 1];
    if (reaction) react(message.id, reaction);
  }}
>
  {posts.map((post) => (
    <MessageListRow key={post.id} id={post.id} role={post.mine ? "user" : "assistant"} author={post.author}>
      {post.text}
    </MessageListRow>
  ))}
</MessageList>
```

- Use a plain list instead for messages that do not arrive live, such as an inbox.

While older history may load, set `hasOlder`, and `loadingOlder` while it loads: the list keeps room above the first message for "Loading older messages", so nothing moves as it shows. Fetch older pages ahead of the reader, newer before older, rather than waiting for them to reach the top, so they seldom see it.

Props (* is required):
- actionsRef: Ref<MessageListActions>. Gets the list's actions: `reveal(id)` brings a message into view, drawing it first if it is not drawn, for a quote, a link to a message, or find in chat; `jumpToNewest()` goes to the end and follows new messages again.
- children*: ReactNode. The `Message`s, oldest first, or your own message components marked `data-ouro-message-list-item` (see `MessageList`).
- className: string. Layout only: the list's height (`h-96`, `flex-1`), margins. It scrolls inside that height, so give it one. Appearance classes warn in development.
- conversation: Key. Which conversation the messages are, such as its id.
- estimatedItemHeight: number. The height, in CSS pixels with its margins, the list takes for a row it has not measured yet, from its first commit: the usual height of your rows.
- estimateItemHeight: ((key: string) => number | undefined). Optional per-child height estimate, in CSS pixels without the row gap, for an unmeasured row.
- find: MessageListFind. Finds `find.query` in the messages and marks the matches in the text drawn, the current one in a stronger colour.
- foot: ReactNode. A composer that floats over the list's bottom edge, as a phone's messaging app floats its own, so the messages scroll on beneath it instead of stopping at an opaque bar across the pane's foot.
- hasOlder: boolean = false. Whether older messages may still load above, until the reader reaches the start of the conversation.
- heightCache: Map<string, number>. A map the list writes the heights of its children into, under a child's key and the list's width in CSS pixels, rounded to a multiple of `BUCKET`, and reads before it measures.
- initialAnchor: string. The `id` of the message to open at, such as one found by search or a link to it, or the `key` of the child that holds it (the message's own id, where a row component of yours takes no `id`).
- jumpLabel: string = "Jump to latest". The button that appears once the reader scrolls up, for other languages.
- label*: string. What the conversation is, for screen readers: "Conversation with Ouro". Required, so the region has a name.
- loadingOlder: boolean. Whether older messages are loading above: a small "Loading older messages" shows over the top of the list, and screen readers hear it once. It sits over the messages, not among them, so starting and ending it moves no message.
- loadingOlderLabel: string = "Loading older messages". What shows while older messages load, for other languages.
- maxWidth: number. The widest the conversation gets, in CSS pixels, centred in a wider list (`960` is 60rem at the default font size), so in a wide window the user's own messages stay near the others' and the eye never crosses an empty field between them.
- newMessageLabel: ((author: string, text: string) => string) = (author, text) => `${author}: ${text}`. What screen readers hear when a new message arrives, for other languages. It gets the author's name and the message's text. The user's own messages are not read back.
- onFindMatches: ((report: MessageListFindReport) => void). Called with how many matches there are and which is current, whenever either changes, or `partial` does. See `MessageListFindReport`.
- onMessageKeyDown: ((message: HTMLElement, event: KeyboardEvent<HTMLElement>) => void). A key pressed while a message itself has focus, not a control inside it, before the list's own keys: shortcuts on the focused message, such as 1 to 6 for quick reactions.
- pageKeys: boolean = true. Whether Page Up and Page Down on a focused message move a page through the messages, as ⌥↑ and ⌥↓ do on a Mac.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- springy: boolean = true. Whether the messages spring as the reader scrolls, as in a phone's messages app: each one trails the scroll a little, the farther from where the reader scrolls (the finger, the pointer, the focused message) the more, and catches up on a spring.
- timeDividers: number | false = 15. The minutes of quiet after which the list draws a centred day-and-time divider ("Today 1:30 PM") before the next message, read from each message's `dateTime`.
- windowing: boolean | number = true. Whether a long conversation draws only the messages near its view.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.

```ts
type FindFold = "none" | "case" | "accents" | "all";
interface MessageListActions {
  /** Brings the message whose `id` is given into view, drawing it first if the list has not, and stops following new messages. */
  reveal(id: string, options?: MessageListRevealOptions): Promise<boolean>;
  /** Goes to the newest message and follows new messages again, as "Jump to latest" does, leaving focus where it is. */
  jumpToNewest(): void;
  /** Holds the reader's place after the host changes the list's surroundings, before the next animation frame. At its end the list follows its end; while scrolled up it holds the message being read instead. */
  holdPlace(): void;
  /** Stops following new messages and holds the list where it is until it is scrolled, for a host that opened the list at a message whose followers are still coming: at its end, the list would otherwise follow them as they came. */
  stay(): void;
}
interface MessageListFind {
  /** The text to look for. Nothing is found while it is empty. */
  query: string;
  /** What the match ignores: `"none"`, `"case"`, `"accents"` or `"all"`. @default "all" */
  fold?: FindFold | undefined;
  /** A language tag for case, such as `"tr"`, where `I` and `i` are different letters from the dotted İ and dotless ı. */
  locale?: string | undefined;
  /** Which match is the current one, counted through the whole list, oldest first, from the first. It wraps round past either end. @default 0 */
  current?: number | undefined;
}
interface MessageListFindReport {
  /** How many matches the messages in the list hold. */
  count: number;
  /** The index of the current match, or null when there is nothing to point at. */
  current: number | null;
  /** True while older messages may still load (`hasOlder`), so a match may lie above the ones counted. */
  partial: boolean;
}
type MessageListRevealBlock = "center" | "start" | "nearest";
interface MessageListRevealOptions {
  /** Whether the message takes focus, as for a quote the reader pressed. @default false */
  focus?: boolean | undefined;
  /** Where in the view it goes. @default "center" */
  block?: MessageListRevealBlock | undefined;
}
```
