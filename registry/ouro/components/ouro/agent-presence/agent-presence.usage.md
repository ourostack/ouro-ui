# AgentPresence

Generated from the source beside it and installed with it, so the two match.

The person's always-visible sign of which of their agents are listening to something on their behalf, such as a meeting, with Stop one click away. A chip with the agent sparkle says "inbox agent listening", or "2 agents listening"; it opens a popover that lists each agent, what it listens for and a Stop, plus Stop all with two or more. It never hides itself while an agent listens (no fading, no collapsing), and renders nothing when none does. `compact` shows only the sparkle and a count, and `unread` a dot when an agent left something for the person.

```tsx
import { AgentPresence } from "@/components/ouro/agent-presence/agent-presence";

<AgentPresence
  label="Agents listening"
  agents={[{ id: "inbox", name: "inbox agent", doing: "listening for your name" }]}
  onStop={(id) => stopListening(id)}
/>
<AgentPresence label="Agents listening" agents={agents} onStop={stop} onStopAll={stopAll} compact unread />
```

- Use `Avatar` or `Badge` instead to show who is present in a conversation, and `toast()` for a one-off notice.

The chip is a button named by the count and the names ("2 agents listening: inbox agent, research agent"). When an agent starts or stops listening, screen readers hear it once, politely ("inbox agent is now listening", "inbox agent stopped"). When a Stop goes with its agent, focus moves to the next Stop, and when the last agent goes, to the control after the chip.

Props (* is required):
- agents*: readonly ListeningAgent[]. The agents listening now. With none, AgentPresence renders nothing; keep it mounted, so it can say when an agent stops or starts.
- className: string. Layout only: margins, placement (`ms-auto`). Appearance classes warn in development; use `size`.
- compact: boolean. Only the sparkle and a count, for a tight bar or a floating mini-window. Its name still says who is listening.
- label*: string. Names the list of agents: the popover's title, "Agents listening". It is always required.
- labels: AgentPresenceLabels. The words it says, for other languages.
- onStop*: (id: string) => void. Called with an agent's `id` when the person presses its Stop. Stop the agent and drop it from `agents`; AgentPresence says "inbox agent stopped" once it has gone. The person may stop any agent here.
- onStopAll: (() => void). Called when the person presses Stop all, which shows with two agents or more. Without it, Stop all calls `onStop` for each agent.
- ref: Ref<HTMLSpanElement>. Reaches the rendered element.
- size: "sm" | "md" | "lg" = "sm". The chip's size, Button's sizes.
- unread: boolean. Shows a dot on the chip: an agent left something for the person. AgentPresence opens nothing for it; the app shows what was left where it belongs.

```ts
interface AgentPresenceLabels {
  /** The chip for one agent. @default (name) => `${name} listening` */
  one?: ((name: string) => string) | undefined;
  /** The chip for several. @default (count) => `${count} agents listening` */
  many?: ((count: number) => string) | undefined;
  /** Said once when an agent starts listening. @default (name) => `${name} is now listening` */
  started?: ((name: string) => string) | undefined;
  /** Said once when an agent stops, whoever stopped it. @default (name) => `${name} stopped` */
  stopped?: ((name: string) => string) | undefined;
  /** Each agent's Stop button. Screen readers hear the agent's name after it. @default "Stop" */
  stop?: string | undefined;
  /** The button that stops every agent. @default "Stop all" */
  stopAll?: string | undefined;
  /** What screen readers hear for the unread dot. @default "Something new from your agents" */
  unread?: string | undefined;
  /** The popover's close button, which shows when it has keyboard focus. @default "Close" */
  close?: string | undefined;
}
interface ListeningAgent {
  /** Stays the same while the agent listens; `onStop` gets it back. */
  id: string;
  /** What the person calls the agent, by its role: "inbox agent". */
  name: string;
  /** What it listens for, in a few words: "listening for your name, and anything about the empty state". */
  doing?: string | undefined;
}
```
