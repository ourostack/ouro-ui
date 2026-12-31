# PlanApproval

Generated from the source beside it and installed with it, so the two match.

An agent's plan, waiting for the person before the agent starts on it: Approve, or Request changes, which opens a field to say what should change. Once answered, here or in another app, the buttons give way to one line that says who answered and from where, "Approved by Ana from their phone", which a screen reader hears, with any feedback under it; if the person was on a button or in the field, focus moves to that line. Approve and Request changes are the person's alone: its agent side, `planApprovalAx`, declares them person-only, so no agent door offers them.

```tsx
import { PlanApproval } from "@/components/ouro/plan-approval/plan-approval";

<PlanApproval title="Your agent's plan for dinner" onApprove={approve} onRequestChanges={revise} answer={answer}>
  <Plan steps={steps} />
</PlanApproval>
```

- Use `PermissionPrompt` instead for one action the agent wants to take, and `ConfirmDialog` instead to confirm the person's own action in your app.

Props (* is required):
- answer: PlanAnswer. The person's answer, once they have given it, in this app or another: the buttons give way to who answered.
- answering: "approve" | "changes". Which answer is on its way, while your app sends it: that button shows it is busy, and the others turn off.
- approveLabel: string = "Approve". The approve button's label.
- cancelLabel: string = "Cancel". The button that closes the feedback field.
- children*: ReactNode. The plan, as your app renders it: steps, a list, Markdown.
- className: string. Layout only: margins, width (`mt-2`, `max-w-xl`). Appearance classes warn in development.
- feedbackLabel: string = "What should change?". The feedback field's label.
- headingLevel: 2 | 3 | 4 | 5 | 6 = 3. The title's heading level, one below the section's heading, as Card's.
- onApprove: (() => void). Called when the person presses Approve.
- onRequestChanges: ((feedback: string) => void). Called with what the person wrote when they send a request for changes.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- requestChangesLabel: string = "Request changes". The button that opens the feedback field.
- sendLabel: string = "Send". The button that sends the feedback.
- title*: ReactNode. What the plan is for, as its title: "Your agent's plan for dinner".

```ts
interface PlanAnswer {
  /** What they chose. */
  decision: "approved" | "changes-requested";
  /** Who answered: "Ana", "you". */
  by: ReactNode;
  /** Where they answered from, such as "the desktop app" or "their phone": "Approved by Ana from their phone". */
  app?: ReactNode;
  /** When, already formatted ("9:41", `<RelativeTime>`). */
  at?: ReactNode;
  /** What they asked to change, shown under the answer. */
  feedback?: ReactNode;
}
```
