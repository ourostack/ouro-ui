# SubagentThread

Generated from the source beside it and installed with it, so the two match.

A piece of work your agent handed to a helper agent, as a row in the conversation: who, what for, and where it stands, with what they are doing now while they run and what came of it once they finish, how many steps they took and for how long. Open thread opens everything they did in your `ThreadRail`, inside `ThreadLayout`, which gives focus back to the button when the thread closes. A helper waiting for the person says "Waiting for you"; put the `PermissionPrompt` or `PlanApproval` they wait on in their thread.

```tsx
import { SubagentThread } from "@/components/ouro/subagent-thread/subagent-thread";

<ThreadLayout
  conversation={<SubagentThread name="Research helper" task="Find three weeknight dinners" status="running" latest="Reading recipes/roast.md" steps={4} duration={38} onOpen={() => setOpen(true)} open={open} />}
  thread={open ? <ThreadRail label="Research helper's thread" title="Research helper" onClose={() => setOpen(false)}>{calls}</ThreadRail> : null}
/>
```

- Use `ToolCall` instead for one call to a tool, and `ToolCallGroup` for several in a row.
- Use `AgentPresence` instead for agents listening on the person's behalf outside a conversation.

Props (* is required):
- className: string. Layout only: margins, width (`mt-1`). Appearance classes warn in development.
- controls: string. The `id` of the `ThreadRail` this button opens: the button points at it (`aria-controls`) while `open`, so a screen reader knows the rail is its panel.
- duration: number. How long they have worked, in seconds, shown short: "1m 4s".
- latest: ReactNode. What they are doing right now, shown while they run or wait: "Reading recipes/roast.md".
- name*: ReactNode. Who the agent handed the work to, as the person knows them: "Research helper".
- onOpen: (() => void). Called when the person presses Open thread: open the helper's thread in your `ThreadRail` beside the conversation. The button shows only when you pass it.
- open: boolean. Whether their thread is open now: the button is filled, and says so to a screen reader (`aria-expanded`).
- openLabel: string = "Open thread". The button's label. A screen reader hears it with the helper's name: "Open thread for Research helper".
- ref: Ref<HTMLElement>. Reaches the rendered element.
- status*: "failed" | "running" | "done" | "waiting". Where their work stands, as a ToolCall's does. `running` shows a spinner; `done` a tick; `failed` a cross and "Failed"; `waiting` (for the person, such as for their permission) a clock and "Waiting for you".
- steps: number. How many steps they have taken so far, such as tool calls: "12 steps".
- summary: ReactNode. What came of it, shown once they are done or have failed: "Found three weeknight dinners."
- task*: ReactNode. What they were asked to do, in a few words: "Find three weeknight dinners".
