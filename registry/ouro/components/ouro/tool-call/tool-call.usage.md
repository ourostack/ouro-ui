# ToolCall

Generated from the source beside it and installed with it, so the two match.

One call an agent made to a tool, as a row in its conversation: a status icon, what it did, a summary of the arguments and how long it took. A call with `output` is a Collapsible whose title is the row, and it opens to show the output in a CodeBlock. A failed call says "Failed" and a waiting one "Waiting for you" in words, not only by colour, and a screen reader hears the status after the row.

```tsx
import { ToolCall } from "@/components/ouro/tool-call/tool-call";

<ToolCall name="Ran command" detail="npm test" status="done" duration={4.2} output={log} outputLanguage="ansi" />
```

- Use `ToolCallGroup` instead for several calls in a row, under one "Ran 3 tools" line.
- Use `ThinkingBlock` instead for the agent's reasoning, and `CodeBlock` alone for code that isn't a tool's output.

Props (* is required):
- className: string. Layout only: margins, width (`mt-1`). Appearance classes warn in development.
- defaultOpen: boolean. Shows the output first, when the component keeps its own state.
- detail: ReactNode. A short summary of its arguments, in the code font, cut short on one line: `recipes/roast.md`, `npm test`.
- duration: number. How long it took, in seconds, shown short at the row's end: "1.2s", "2m 5s".
- name*: ReactNode. What the agent did, as the person reads it: "Read file", "Ran command", "Searched the web".
- onOpenChange: ((open: boolean) => void). Called with the new state when the person shows or hides the output.
- open: boolean. Whether the output shows, when you control it. Pair it with `onOpenChange`.
- output: string. What the tool gave back, as plain text. With it the row opens to show it in a CodeBlock.
- outputLanguage: string. The output's language, for CodeBlock: `"ansi"` reads terminal escape codes as colours.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- status*: "failed" | "running" | "done" | "waiting". Where the call stands. `running` shows a spinner; `done` a tick; `failed` a cross and "Failed"; `waiting` (for the person, such as for their permission) a clock and "Waiting for you".
