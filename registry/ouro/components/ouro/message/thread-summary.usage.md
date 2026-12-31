# ThreadSummary

Generated from the source beside it and installed with it, so the two match.

The line under a post that leads to its thread: who replied, "N replies" (a button that opens the thread) and when the last reply came. Before anyone has replied it is a quiet "Reply" button with a reply arrow, to start the thread, which ends a post's name line and shows on hover and focus where a mouse points.

```tsx
import { ThreadSummary } from "@/components/ouro/message/thread-summary";

<ThreadSummary count={thread.replies.length} repliers={thread.repliers} lastReply={formatTime(thread.lastReplyAt)} onOpen={() => openThread(thread.id)} />
```

- Use `Button` instead for an action that is not about a thread, and `AvatarGroup` alone to show who is in something.

Pass it to `Message`'s `thread`, under a `variant="post"` message, or a `chat` message in a channel without threads whose message has replies.

Props (* is required):
- alwaysShown: boolean = false. Keeps the quiet Reply button visible in a post with no replies, where a mouse points, instead of showing it only on hover or focus. Pass it for a channel's posts, where a reader scanning must see which posts nobody has answered; leave it off for a chat message, where hover-only stays the default. Reply's place, size and style don't change: only whether it starts shown.
- className: string. Layout only: margins (`mt-1`). Appearance classes warn in development.
- count*: number. How many replies the thread has. With none, the summary is a single small "Reply" button that opens the thread to write the first one. As a post's `thread`, that button sits at the end of the post's line of name and time, so it adds no row. Where a mouse or trackpad points, it shows only while the pointer is over the post or focus is in it, unless `alwaysShown` is set; on a touch screen it always shows, in the same place.
- label: string. What screen readers hear for the button, when its words alone ("2 replies") would repeat from post to post: "2 replies to Riley's post Settings mockups". Start it with the words the button shows, so speech input that says them still finds it (WCAG's label in name).
- lastReply: string. When the last reply came, already formatted for the reader ("7:44 AM").
- lastReplyDateTime: string. The same moment for machines, as an ISO date: the `<time>` element's `dateTime`.
- lastReplyLabel: ((time: string) => string) = (time) => `Last reply ${time}`. The words around the last reply's time, for other languages.
- onOpen*: (event: MouseEvent<HTMLElement>) => void. Opens the thread, with the click event, so the app can check `event.isTrusted`.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- repliers: readonly ThreadReplier[]. Who replied, in the order to show them. The first three show as small overlapping faces: the picture, or one initial on the person's colour; the count beside them says how many replied in all.
- repliersLabel: string = "Replied". What screen readers hear for the repliers' avatars, for other languages.
- repliesLabel: ((count: number) => string) = (count) => count === 1 ? "1 reply" : `${count} replies`. The button's words for a count, for other languages.
- replyLabel: string = "Reply". The button's words before anyone has replied, for other languages.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.

```ts
interface ThreadReplier {
  /** Their name, for the avatar's initials and for screen readers. */
  name: string;
  /** Their picture's URL. Without it the avatar shows initials. */
  src?: string | undefined;
  /** Their id, so their face takes the same colour here as it does elsewhere (Avatar's `idForColor`). Without it the colour comes from `name`, so a renamed person's face changes colour. */
  idForColor?: string | undefined;
}
```
