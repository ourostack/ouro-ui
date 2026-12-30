# ModelPicker

Generated from the source beside it and installed with it, so the two match.

The model an agent's reply will come from, in the actions row of a `Composer`: a soft filled button with the chosen model's name that opens the list of models, each with its name, an optional line on what it is good for, an optional badge (a cost multiplier such as `"0.33x"`, or `"Preview"`) and an optional `provider`, drawn as a small round mark with its first letter (or the app's own `mark`, which the button shows too), under optional headings. A model that can't be chosen now says why on its row, and the models marked `more` wait under a More models row at the list's end.

```tsx
import { ModelPicker } from "@/components/ouro/model-picker/model-picker";

<Composer
  label="Ask your agent"
  onSend={send}
  actions={
    <ModelPicker
      label="Model"
      value={model}
      effort={effort}
      onValueChange={(next, nextEffort) => save(next, nextEffort)}
      onEffortChange={(nextEffort) => save(model, nextEffort)}
      models={[
        { label: "Standard", models: [{ value: "gpt-6-mini", name: "GPT-6 mini", badge: "0x" }] },
        { label: "Premium", models: [{ value: "claude-sonnet-5", name: "Claude Sonnet 5", badge: "1x", efforts: ["low", "medium", "high"], defaultEffort: "medium" }] },
      ]}
    />
  }
/>
<ModelPicker label="Model" models={[]} disabledReason="Models appear once you're signed in" />
```

- Use `Select` instead to choose a value in a form, with a label above it, and `Combobox` to search something other than models, or to search on your server.

The menu opens above the button, as a Composer sits at the bottom of a chat, and a row's list opens beside it, on hover, a press or the arrow key, on whichever side has room. A long list of models (from `searchFrom`, eight by default) has a search at its top, which opening the list with a press or a key puts focus in. Typing filters every model, those under More models too, by name, provider and description, ignoring case and accents; a heading with no model left hides, and a line says when none match. The arrow keys move through the models from the search, Enter picks, and Escape closes one menu at a time. In a shorter list, typing a name's first letters moves to it.

Props (* is required):
- backLabel: string = "Back". The row at the top of a menu shown as a phone's sheet, which goes back to the menu before it.
- className: string. Layout only: margins, grid placement (`me-auto`). Appearance classes warn in development.
- contextWindow: string | null. The chosen context window's `value`, when you keep it. One the chosen model does not offer shows as the model's `defaultContextWindow`. Pair it with `onContextWindowChange`, and save the window `onValueChange` gives too.
- contextWindowLabel: string = "Context window". The Context window row's label in the picker's menu, which names its menu too.
- defaultValue: string | null. The model chosen at first, when the picker keeps its own choice.
- disabled: boolean. Turns the picker off, as while a reply is streaming.
- disabledReason: string. Why the picker can't be used now, such as before the models load: `"Models appear once you're signed in"`.
- effort: string | null. The chosen effort's `value`, when you keep it. One the chosen model does not offer shows as the model's `defaultEffort`. Pair it with `onEffortChange`, and save the effort `onValueChange` gives too.
- effortLabel: string = "Effort". The Effort row's label in the picker's menu, which names its menu too.
- emptyLabel: string = "No models match". The line the model list shows when the search matches nothing. Translate it with your app.
- footer: ReactNode. One more fact about the chosen model for the model list's foot, such as how much of its context window the conversation fills (`"~12k of ~200k tokens, estimated"`).
- label*: string. What the picker chooses, read as the button's name and shown over the list on phones: `"Model"`. Required: every control needs a name.
- models*: ModelPickerModels. The models: `[{ value: "gpt-6", name: "GPT-6", badge: "1x" }]`, and groups as `{ label: "Premium", models: [...] }`.
- moreLabel: string = "More models". The row at the end of the model list that opens the models marked `more`.
- onContextWindowChange: ((contextWindow: string) => void). Called with the context window's `value` when the person chooses one from the Context window menu.
- onEffortChange: ((effort: string) => void). Called with the effort's `value` when the person chooses one from the Effort menu.
- onValueChange: ((value: string, effort: string | null, contextWindow: string | null) => void). Called when the person chooses a model, with its `value`, the effort it will run at and its context window: each the one chosen so far when the new model offers it, else the new model's default (or its first), or `null` for a model without `efforts` or `contextWindows`.
- ref: Ref<HTMLDivElement>. The model button.
- searchFrom: number = 8. The number of models (in every group, those that can't be chosen too) from which the list has a search at its top. `0` always shows it, `Infinity` never.
- searchPlaceholder: string = "Search". The search's prompt and name, at the top of the model list. Translate it with your app.
- value: string | null. The chosen model's `value`, when you keep it. Pair it with `onValueChange`.

```ts
interface ModelPickerContextWindow {
  /** What `onContextWindowChange` receives: `"long"`. */
  value: string;
  /** What the picker shows: `"1M"`. */
  name: string;
}
interface ModelPickerEffort {
  /** What `onEffortChange` receives: `"high"`. */
  value: string;
  /** What the picker shows: `"High"`. */
  name: string;
}
interface ModelPickerGroup {
  /** The heading, which also names the group for screen readers. */
  label: string;
  /** The models under it. */
  models: readonly ModelPickerModel[];
}
interface ModelPickerModel {
  /** What `onValueChange` receives when this model is chosen: `"claude-sonnet-5"`. */
  value: string;
  /** What the list and the button show: `"Claude Sonnet 5"`. */
  name: string;
  /** What the button shows when it is too narrow for `name`: `"Sonnet"` for `"Claude Sonnet 5"`. The list shows `name`, and screen readers hear `name` at every width. */
  shortName?: string | undefined;
  /** Who makes the model: `"Anthropic"`. The row shows a small round mark with its first letter before the name, and reads the name after it, so a search for the provider finds its models. */
  provider?: string | undefined;
  /** The app's own small mark for the model, such as a logo `<svg>`, drawn bare at the mark's place instead of the provider's letter in its circle, on the model's row and before its name on the button. */
  mark?: ReactNode;
  /** A short line under the name, on what the model is good for: `"Fast for everyday tasks"`. */
  description?: string | undefined;
  /** A short word at the end of the row: a cost multiplier (`"1x"`, `"0.33x"`) or `"Preview"`. */
  badge?: string | undefined;
  /** Why the model can't be chosen now: `"Needs a Pro plan"`. The row shows it under the name, where a touch reaches it too, and it can't be chosen. */
  disabledReason?: string | undefined;
  /** The reasoning efforts the model offers, as the runtime names them: `["low", "medium", "high"]`. While it is chosen, the button shows the effort after the name, and the menu's Effort row changes it. */
  efforts?: ReadonlyArray<string | ModelPickerEffort> | undefined;
  /** The effort the model runs at until the person picks one: one of `efforts`. @default the first of `efforts` */
  defaultEffort?: string | undefined;
  /** The context windows the model offers, in the order to show: `[{ value: "standard", name: "200K" }, { value: "long", name: "1M" }]`, or names alone, `["200K", "1M"]`. */
  contextWindows?: ReadonlyArray<string | ModelPickerContextWindow> | undefined;
  /** The context window the model runs with until the person picks one: one of `contextWindows`. @default the first of `contextWindows` */
  defaultContextWindow?: string | undefined;
  /** Lists the model under the More models row at the end of the list instead of in the list itself: for the models people seldom pick. A search finds it either way, and the chosen model stays in the list. */
  more?: boolean | undefined;
}
type ModelPickerModels = ReadonlyArray<ModelPickerModel | ModelPickerGroup>;
```
