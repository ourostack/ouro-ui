# ThreadRail

Generated from the source beside it and installed with it, so the two match.

A thread beside its conversation: a labelled landmark with a header and a close button. Escape closes it, unless a field, rich-text editor, menu, listbox or dialog takes the key first. It takes focus when it opens and gives it back when it closes. Its header sits flush on the rail until the thread scrolls under it, then draws a hairline under it.

```tsx
import { ThreadRail } from "@/components/ouro/thread-rail/thread-rail";

<ThreadRail label="Thread" title="Thread" detail="Design reviews" meta="2 replies" onClose={closeThread}>
  <MessageList label="Replies">{replies}</MessageList>
  <Composer label="Reply in thread" onSend={send} />
</ThreadRail>
```

- Use Sheet instead when the thread should cover the page, as on a phone, and close on a tap outside it.

Props (* is required):
- autoFocus: boolean = true. Whether the rail takes focus when it opens. Pass `false` to leave focus where it is.
- children: ReactNode. The thread: usually a `MessageList` and a `Composer`, which fill the rail's height.
- className: string. Layout only: the rail's size and margins. Appearance classes warn in development; the colors come from the theme.
- closeLabel: string = "Close thread". The close button's name, which its tooltip also shows.
- detail: string. One muted line under the heading, cut short with an ellipsis: the conversation the thread belongs to.
- id: string. The rail's `id`, for the control that opens it to point at (`<SubagentThread controls={id}>`).
- initialFocus: RefObject<HTMLElement | null>. The control that takes focus when the rail opens, instead of the rail itself.
- label*: string. The rail's name for screen readers when `title` is left out, such as "Thread". Required, so the rail has a name.
- meta: ReactNode. Muted words after the heading, such as "2 replies".
- onClose*: () => void. Called when the close button is pressed, or Escape is pressed with focus in the rail. The app removes the rail in response.
- returnFocus: RefObject<HTMLElement | null>. Where focus goes when the rail closes, instead of the control that had focus when it opened.
- title: string = the label. The heading's words, which screen readers also hear as the rail's name.
