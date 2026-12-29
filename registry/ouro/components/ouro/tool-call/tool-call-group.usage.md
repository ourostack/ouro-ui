# ToolCallGroup

Generated from the source beside it and installed with it, so the two match.

Several tool calls an agent made in a row, under one line: "Ran 3 tools", with how many failed. It is open while any call is running or waiting for the person, and closes to that line once they all settle; once the person opens or closes it, or uses a call in it, their choice holds. Each call is a ToolCall, which opens to its own output.

```tsx
import { ToolCallGroup } from "@/components/ouro/tool-call/tool-call-group";

<ToolCallGroup
  calls={[
    { id: "1", name: "Read file", detail: "recipes/roast.md", status: "done", duration: 0.4 },
    { id: "2", name: "Ran command", detail: "npm test", status: "running" },
  ]}
/>
```

- Use `ToolCall` instead for a single call, and `ThinkingBlock` instead for the agent's reasoning.

Props (* is required):
- calls*: readonly ToolCallGroupItem[]. The calls, in the order the agent made them.
- className: string. Layout only: margins, width (`mt-2`). Appearance classes warn in development.
- defaultOpen: boolean. Opens it first and keeps it open after the calls settle, until the person closes it.
- onOpenChange: ((open: boolean) => void). Called with the new state when the person opens or closes it.
- open: boolean. Whether it is open, when you control it. Pair it with `onOpenChange`.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- summary: ReactNode. The title in place of "Ran 3 tools", such as the agent's own summary: "Read the recipe and its notes".

```ts
type ToolCallGroupItem = Pick<ToolCallProps, "name" | "status" | "detail" | "duration" | "output" | "outputLanguage"> & {
  /** A stable key for the call, such as the tool call's id from the agent's events. */
  id: string;
};
interface ToolCallProps {
  /** What the agent did, as the person reads it: "Read file", "Ran command", "Searched the web". */
  name: ReactNode;
  /** Where the call stands. `running` shows a spinner; `done` a tick; `failed` a cross and "Failed"; `waiting` (for the person, such as for their permission) a clock and "Waiting for you". */
  status: ToolCallStatus;
  /** A short summary of its arguments, in the code font, cut short on one line: `recipes/roast.md`, `npm test`. */
  detail?: ReactNode;
  /** How long it took, in seconds, shown short at the row's end: "1.2s", "2m 5s". */
  duration?: number | undefined;
  /** What the tool gave back, as plain text. With it the row opens to show it in a CodeBlock. */
  output?: string | undefined;
  /** The output's language, for CodeBlock: `"ansi"` reads terminal escape codes as colours. */
  outputLanguage?: string | undefined;
  /** Shows the output first, when the component keeps its own state. */
  defaultOpen?: boolean | undefined;
  /** Whether the output shows, when you control it. Pair it with `onOpenChange`. */
  open?: boolean | undefined;
  /** Called with the new state when the person shows or hides the output. */
  onOpenChange?: ((open: boolean) => void) | undefined;
  /** Layout only: margins, width (`mt-1`). Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;
}
type ToolCallStatus = "running" | "done" | "failed" | "waiting";
```
