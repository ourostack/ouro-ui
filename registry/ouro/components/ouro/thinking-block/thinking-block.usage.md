# ThinkingBlock

Generated from the source beside it and installed with it, so the two match.

An agent's reasoning before its reply: open while it streams in, then closed to one quiet line, "Thought for 12 seconds", that the person can open again. Once the person opens or closes it, their choice holds. It is a Collapsible, so the title is a 44px row on touch screens and the closed reasoning is found by the browser's page search.

```tsx
import { ThinkingBlock } from "@/components/ouro/thinking-block/thinking-block";

<ThinkingBlock streaming={!done} duration={seconds}>
  {reasoning}
</ThinkingBlock>
```

- Use `Collapsible` instead for a section that isn't an agent's reasoning, and `TypingIndicator` instead to say an agent is writing before any reasoning arrives.

Props (* is required):
- children*: ReactNode. The agent's reasoning, as it streams in. A string keeps its line breaks.
- className: string. Layout only: margins, width (`mt-2`). Appearance classes warn in development.
- defaultOpen: boolean. Opens it first and keeps it open after the reasoning ends, until the person closes it.
- duration: number. How long the agent thought, in seconds, for the finished title: "Thought for 12 seconds".
- onOpenChange: ((open: boolean) => void). Called with the new state when the person opens or closes it.
- open: boolean. Whether it is open, when you control it. Pair it with `onOpenChange`.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- streaming: boolean. Whether the reasoning is still coming in. While it is, the block is open, its title says "Thinking" beside a spinner, and the reasoning is marked busy; when it ends, the block closes to its finished title.
- summary: ReactNode. The finished title in place of "Thought for 12 seconds", such as the agent's own summary: "Checked the ratios".
