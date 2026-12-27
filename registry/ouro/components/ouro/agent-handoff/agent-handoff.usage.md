# AgentHandoff

Generated from the source beside it and installed with it, so the two match.

What a person does once they have seen something built for agents: hand it to their coding agent, as one line to paste, with Copy beside it. The line is in the page's own type, never a terminal's, and a web address in it can break after each "/". Copy is CopyButton, which says it copied on itself, where the person is looking. In a narrow column Copy goes under the line, so the line has the column's whole width. It takes its container's width.

```tsx
import { AgentHandoff } from "@/components/ouro/agent-handoff/agent-handoff";

<AgentHandoff
  label="Hand it to your agent"
  prompt="Build this app's interface with Ouro UI. Read https://ui.ouroboros.bot/llms.txt first and follow it."
  caption="Paste it into your coding agent's chat."
/>
```

- Use `CopyButton` instead for a value that isn't an instruction to an agent, and `CodeBlock` instead for a command to run in a terminal.

Props (* is required):
- aside: ReactNode. At the end of the label's row, such as a Badge with the release the line brings in.
- caption: ReactNode. Under the line, such as "Paste it into your coding agent's chat."
- className: string. Layout only: margins, width (`mt-8`, `max-w-xl`). Appearance classes warn in development.
- copiedLabel: string = "Copied". What the Copy button says once the line is on the clipboard.
- copyLabel: string = "Copy". The Copy button's label.
- failedMessage: string = "The browser blocked copying. Select the line and copy it yourself.". What screen readers hear, and the Copy button's tooltip says, when the browser refused to copy.
- label*: ReactNode. What the person does with the line, above it, which also names the group: "Hand it to your agent".
- prompt*: string. The one line to paste into a coding agent's chat, in the page's own type. A web address in it can break after each "/", between its parts, but not inside "//".
- ref: Ref<HTMLDivElement>. Reaches the rendered element.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.
