# MessageListRow

Generated from the source beside it and installed with it, so the two match.

The headless building block behind `MessageList`'s "your own message components": one item marked `data-ouro-message-list-item` and carrying the list's own `tabindex`, `aria-posinset`, `aria-setsize` and the rest from its first render (via `useMessageListItem()`), so the list tracks its place and its growth the way it does its own `Message`, follows it live without a frame of visual lag, keeps the reader's place among them on a re-key, and announces it once, when `streaming` clears - the same contract `Message` has, without `Message`'s own bubble, avatar or action bar.

```tsx
import { MessageListRow } from "@/components/ouro/message/message-list-row";

<MessageList label="Team chat" className="flex-1">
  {posts.map((post) => (
    <MessageListRow key={post.id} id={post.id} role={post.mine ? "user" : "assistant"} author={post.author}>
      {post.text}
    </MessageListRow>
  ))}
</MessageList>
// A thinking step: tracked for growth, never read aloud (no `author`).
<MessageListRow role="assistant" streaming={thinking.streaming}>
  <ThinkingBlock>{thinking.text}</ThinkingBlock>
</MessageListRow>
```

- Use `Message` instead for a reply that needs its own bubble, avatar or action bar.

Props (* is required):
- author: string. Read aloud once the item stops streaming, as `Message`'s own `name` is. Omit it for an item `MessageList` should track for growth but never announce - a thinking step or a tool call, say - instead of giving it a name nothing shows.
- children*: ReactNode. The item's own content; its text is what gets read back once it's announced.
- role*: "user" | "assistant" | "system". Who it's from, as `Message`'s `role` and `MessageList`'s `data-role` take it.
- streaming: boolean. Marked `aria-busy`, so `MessageList` tracks it without reading it back until it clears.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.
