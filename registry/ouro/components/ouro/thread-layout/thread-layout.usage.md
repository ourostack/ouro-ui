# ThreadLayout

Generated from the source beside it and installed with it, so the two match.

A conversation beside its thread. From 32rem up the conversation takes the rest of the width and the thread its own 20rem. Below that, an open thread takes the whole box and the conversation is hidden, not unmounted. The widths follow the layout's own box, not the window.

```tsx
import { ThreadLayout } from "@/components/ouro/thread-layout/thread-layout";

<ThreadLayout
  conversation={<MessageList label="Messages">{messages}</MessageList>}
  thread={open ? <ThreadRail label="Thread" onClose={closeThread}><MessageList label="Replies">{replies}</MessageList></ThreadRail> : null}
/>
```

- Use `Sheet` instead when the thread should cover the page as a modal panel, and `Resizable` instead when the person sizes the panes.

When a thread that holds focus closes, focus goes back to the control in the conversation that opened it. When none did (a thread opened from a link, or its opener gone since), focus comes to the conversation's heading, or else to the conversation pane itself, a region named by `conversationLabel`, so focus never falls to the page.

Props (* is required):
- className: string. Layout only: the box's size and margins. Appearance classes warn in development; the colors come from the theme.
- conversation*: ReactNode. The main pane: the list and its reply box. It stays mounted while a thread covers it, so its scroll position and its draft stay.
- conversationLabel: string = "Conversation pane". The conversation pane's name, which a screen reader hears when focus comes to the pane: when a thread closes that no control in the conversation opened and the conversation has no heading to take focus. Name it apart from the MessageList inside it, which is a region too. Translate it with the rest of your interface.
- thread: ReactNode. The thread, usually a `ThreadRail`. Pass `null` when no thread is open, and the conversation takes the whole box.
