# AttentionCard

Generated from the source beside it and installed with it, so the two match.

Something that waits on the person: a mention, a question asked of them or a request still unanswered. A badge says why, then where and when, who is asking and what they wrote, with buttons to act on it. Screen readers hear the card by its reason and where it happened ("Asked you, Design review"). With `onOpen` the message is a button that opens where it happened. When an action removes the card (Dismiss, Done), focus moves on to the next card, or the one before when it was the last, so a keyboard user keeps their place in the list.

```tsx
import { AttentionCard } from "@/components/ouro/attention-card/attention-card";

<AttentionCard reason="Asked you" tone="warning" title="Design review" from="Ana Lind" time="9:41" onOpen={open}>
  Can you look at the second draft before noon?
</AttentionCard>
```

- Use `Message` instead for a message inside its conversation, `Alert` for a notice from the app itself, and `Item` for a row in a plain list.

Props (* is required):
- actions: ReactNode. Buttons under the message, such as a quick reply or Dismiss.
- children: ReactNode. What they wrote, cut to two lines.
- className: string. Layout only: width, margins, grid placement (`mt-2`). Appearance classes warn in development; use `tone`.
- from*: string. Who is asking. Their name comes before the message.
- onOpen: (() => void). Makes the message a button that opens where it happened.
- reason*: string. Why it needs the person, as a short label in a badge ("Mentioned you", "Asked you").
- ref: Ref<HTMLElement>. Reaches the rendered element.
- time: ReactNode. When, already formatted ("9:41", `<RelativeTime>`).
- title*: string. Where it happened: the conversation, thread or document's name.
- tone: "primary" | "secondary" | "destructive" | "success" | "warning" = "primary". The badge's color role from the theme, named after its token: `warning` for a question that waits on an answer, `secondary` for something quieter.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.
