# PermissionPrompt

Generated from the source beside it and installed with it, so the two match.

An agent asking the person's permission before it acts: what it wants to do, exactly what it would run, why, and how risky it is, with Allow once and Deny. Once answered, here or in another app, the buttons give way to one line that says who answered and from where, "Allowed by Ana from their phone", which a screen reader hears; if the person was on a button, focus moves to that line. Allow and Deny are the person's alone: its agent side, `permissionPromptAx`, declares them person-only, so no agent door offers them.

```tsx
import { PermissionPrompt } from "@/components/ouro/permission-prompt/permission-prompt";

<PermissionPrompt
  title="Your agent wants to run a command"
  detail="npm install left-pad"
  reason="To add the package the importer needs."
  risk="medium"
  onAllow={allow}
  onDeny={deny}
  answer={answer}
/>
```

- Use `ConfirmDialog` instead to confirm the person's own action in your app, and `AttentionCard` instead to list a request that waits elsewhere.

Props (* is required):
- allowLabel: string = "Allow once". The allow button's label.
- answer: PermissionAnswer. The person's answer, once they have given it, in this app or another: the buttons give way to who answered.
- answering: "allow" | "deny". Which answer is on its way, while your app sends it: that button shows it is busy and neither presses again.
- className: string. Layout only: margins, width (`mt-2`, `max-w-xl`). Appearance classes warn in development.
- denyLabel: string = "Deny". The deny button's label.
- detail: string. Exactly what it would run or change, as plain text, shown in a CodeBlock: `npm install left-pad`.
- headingLevel: 2 | 3 | 4 | 5 | 6 = 3. The title's heading level, one below the section's heading, as Card's.
- onAllow: (() => void). Called when the person presses Allow once.
- onDeny: (() => void). Called when the person presses Deny.
- reason: ReactNode. Why it asks, in the agent's words: "To add the package the importer needs."
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- risk: "medium" | "low" | "high". How much could go wrong if the person allows it, as a badge: low, medium or high.
- title*: ReactNode. What the agent wants to do, as a sentence: "Your agent wants to run a command".

```ts
interface PermissionAnswer {
  /** What they chose. */
  decision: "allowed" | "denied";
  /** Who answered: "Ana", "you". */
  by: ReactNode;
  /** Where they answered from, such as "the desktop app" or "their phone": "Allowed by Ana from their phone". */
  app?: ReactNode;
  /** When, already formatted ("9:41", `<RelativeTime>`). */
  at?: ReactNode;
}
```
