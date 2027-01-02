# ContextMeter

Generated from the source beside it and installed with it, so the two match.

How much of the model's context window an agent's conversation takes, in the actions row of a `Composer`: a small ring that fills as the conversation grows. It stays quiet until it matters: below 80% it is a muted ring with no number; from 80% it turns to the warning tone and shows its percentage, and from 95% the destructive tone. A press, or Enter on it, opens its details: "48K of 200K tokens (24%)", and what fills the window when `breakdown` is given. Pass `estimated` when the counts are an estimate: they show with `~`, are read as "about" and the details say "estimated".

```tsx
import { ContextMeter } from "@/components/ouro/context-meter/context-meter";

<Composer
  label="Ask your agent"
  onSend={send}
  actions={<ContextMeter used={usage.total} limit={model.contextWindow} breakdown={[{ label: "Messages", tokens: usage.messages }, { label: "Tools", tokens: usage.tools }]} />}
/>
<ContextMeter used={Math.round(chars / 4)} limit={200000} estimated />
```

- Use `Progress` instead for work that finishes, and `LevelMeter` for a live microphone level.

It is a `meter` named by its `label`, from 0 to `limit`, with the same words as its value text, so a screen reader hears it without opening anything. Token counts show in the reader's locale once the page has hydrated, and in en-US in the server's HTML.

Props (* is required):
- breakdown: readonly ContextMeterPart[]. What fills the window, in the details under the total: `[{ label: "Tools", tokens: 12000 }]`, in the app's words (system, messages, tools, files).
- className: string. Layout only: margins, grid placement (`ms-1`). Appearance classes warn in development.
- estimated: boolean. The counts are an estimate, as from the conversation's length in characters, not the count the model reported: the numbers show with `~` (read as "about") and the details say "estimated".
- label: string = "Context window". What the meter measures, read as its name and shown over its details.
- limit*: number. The model's context window, in tokens: `200000`. While it is unknown, don't render the meter.
- ref: Ref<HTMLButtonElement>. The button that opens the details.
- used*: number. Tokens the conversation takes in the model's context window now.

```ts
interface ContextMeterPart {
  /** What it is, in the app's words: `"System"`, `"Messages"`, `"Tools"`, `"Files"`. */
  label: string;
  /** How many tokens it takes. */
  tokens: number;
}
```
