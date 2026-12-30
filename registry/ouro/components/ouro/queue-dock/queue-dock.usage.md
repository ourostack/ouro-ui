# QueueDock

Generated from the source beside it and installed with it, so the two match.

The messages a person typed while their agent was busy, waiting above the Composer to go next, in order. Each is shown in full, with Edit, Send now and Remove; your app does what each says and updates `items`. A screen reader hears the count when it changes, "2 messages queued", and "No messages queued" when the last one leaves. When a message leaves while one of its buttons holds focus, focus moves to the next message's buttons, or to the Composer under the dock when it was the last.

```tsx
import { QueueDock } from "@/components/ouro/queue-dock/queue-dock";

<QueueDock items={queued} onEdit={editQueued} onSendNow={sendNow} onRemove={unqueue} />
<Composer label="Message your agent" onSend={(text) => (busy ? queue(text) : send(text))} />
```

- Use `Composer`'s `quote` instead for a message the person is replying to, and `MessageList` for messages already sent.

Props (* is required):
- className: string. Layout only: margins, width (`mb-2`). Appearance classes warn in development.
- items*: readonly QueuedMessage[]. The messages waiting, in the order they will be sent. With none the dock renders nothing.
- labels: QueueDockLabels. Its words, for apps in other languages.
- onEdit: ((id: string) => void). Called with a message's id when the person presses Edit. Take it out of `items`, so it can't be sent while they edit it, put its text in your Composer after any draft there, and focus the Composer; sending it queues it again at the end. Without it there is no Edit.
- onRemove*: (id: string) => void. Called with a message's id when the person presses Remove: take it out of `items`.
- onSendNow: ((id: string) => void). Called with a message's id when the person presses Send now: send it at once, without waiting for the agent's turn to end, and take it out of `items`. Without it there is no Send now.
- ref: Ref<HTMLElement>. Reaches the rendered element.

```ts
interface QueuedMessage {
  /** Your app's id for it, passed back to `onEdit`, `onSendNow` and `onRemove`. */
  id: string;
  /** What the person wrote, as plain text. The dock shows it in full, line breaks kept. */
  text: string;
}
interface QueueDockLabels {
  /** The dock's heading, which names it, and what a screen reader hears when the count changes: "2 messages queued". */
  heading?: ((count: number) => string) | undefined;
  /** What a screen reader hears when the last one leaves the queue. @default "No messages queued" */
  empty?: string | undefined;
  /** @default "Edit" */
  edit?: string | undefined;
  /** @default "Send now" */
  sendNow?: string | undefined;
  /** @default "Remove" */
  remove?: string | undefined;
}
```
