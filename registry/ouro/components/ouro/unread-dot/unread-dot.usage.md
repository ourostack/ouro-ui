# UnreadDot

Generated from the source beside it and installed with it, so the two match.

The dot that marks something unread: a small round dot in the theme's primary color, with a spoken label. It stays a circle in an app that draws `rounded-full` as a squircle capsule. ConversationList and Command draw it for their unread rows; use it for an unread mark of your own, such as a chat row's mark slot.

```tsx
import { UnreadDot } from "@/components/ouro/unread-dot/unread-dot";

<UnreadDot label="Unread" />
```

- Use `Avatar`'s `presence` instead when the dot says whether a person is online, and `Badge` for a count.

Props (* is required):
- dot: boolean = true. Draws the dot. Pass `false` where a mark takes the dot's place: screen readers still hear `label`, and nothing is drawn.
- label*: string. What screen readers hear for the dot, such as "Unread". A required prop.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.
