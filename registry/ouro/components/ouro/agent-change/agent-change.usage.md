# AgentChange

Generated from the source beside it and installed with it, so the two match.

The line above a pane's settings that says what the agent changed and who changed it, with Dismiss, and Undo when you pass `onUndo`. Wrap each setting the agent can change in an `AgentChangeTarget`: the pane scrolls it into view without moving focus, it shows its old value, then the new one, and a soft highlight on its row fades. Dismiss clears the line and the highlight and leaves the setting changed. A screen reader hears the change once, politely. With `change` null it draws nothing of its own and reads nothing from the page.

```tsx
import { AgentChange } from "@/components/ouro/agent-change/agent-change";

<AgentChange change={change} onDismiss={() => setChange(null)} onUndo={undo}>
  <AgentChangeTarget name="Text size" before={before} after={size}>
    {(value) => <Select label="Text size" value={value} onValueChange={setSize} options={sizes} />}
  </AgentChangeTarget>
</AgentChange>
```

- Use `Alert` instead when the message is about something other than a setting your app just changed.

Props (* is required):
- change*: AgentChangeInfo | null. The change to show, or `null` for nothing: the line, the highlight and the observers go away, and the settings show their current values.
- children: ReactNode. The settings: `AgentChangeTarget`s among whatever else the pane holds.
- className: string. Layout only: margins, width (`mb-2`). Appearance classes warn in development.
- labels: AgentChangeLabels. Its words, for apps in other languages.
- onDismiss*: (kind: "dismiss" | "changed") => void. Called with `"dismiss"` when the person presses Dismiss, and with `"changed"` when a setting the receipt names changes again. Clear `change` in both. The setting itself stays as it is.
- onUndo: (() => void). Called when the person presses Undo: put the settings back, then clear `change`. Leave it out and Undo is not drawn.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- showingLabel: string. A line to show in place of the summary while the settings replay, for apps that want one. Unset, the line keeps the summary throughout.

```ts
interface AgentChangeInfo {
  /** What changed, naming the setting: "Text size set to Large". */
  summary: string;
  /** Who changed it: "Your agent". */
  by: string;
  /** Why, when the person would want to know: "so the page is easier to read". Shown and announced after `summary · by`. */
  reason?: string | undefined;
  /** Tells this receipt from the last when a pair in a row could read alike. A receipt is announced once; the same `id` with new text is the same receipt. Without it, the summary, who and why identify the receipt. */
  id?: string | undefined;
  /** The names of the `AgentChangeTarget`s this change touched. Without it, the targets whose `before` and `after` differ. */
  targets?: readonly string[] | undefined;
}
interface AgentChangeLabels {
  /** @default "Dismiss" */
  dismiss?: string | undefined;
  /** @default "Undo" */
  undo?: string | undefined;
}
```

# AgentChangeTarget

One setting an agent can change, inside an `AgentChange`. Its children draw the control with the value it is given: `before` until the row is in view and has been read, then `after`, with a soft highlight over the row that fades. Reduced motion shows `after` at once. A person who focuses or presses the row first gets `after` for their action. Outside a receipt, or with `change` null, it passes `after` through and observes nothing.

```tsx
import { AgentChangeTarget } from "@/components/ouro/agent-change/agent-change";

<AgentChangeTarget name="Reduce motion" before={false} after={reduceMotion}>
  {(value) => <Switch label="Reduce motion" checked={value} onCheckedChange={setReduceMotion} />}
</AgentChangeTarget>
```

- Use a plain control instead when the setting is never changed by an agent.

Props (* is required):
- after*: T. The value now.
- before*: T. The value before the agent changed it.
- children*: (value: T) => ReactNode. Draws the control with the value to show: `before` first, then `after`.
- className: string. Layout only: margins, width.
- isEqual: ((a: T, b: T) => boolean). Whether a before and an after value match, for values `Object.is` can't tell apart: an object, say. Arrays are compared entry by entry already.
- name*: string. The setting's name, which `AgentChangeInfo.targets` lists.
