# ColorField

Generated from the source beside it and installed with it, so the two match.

A color on the Field contract: a swatch that opens the system color picker, next to the same color as hex text, kept in step both ways. Typing a whole hex (`#36f` or `#3366ff`) moves the swatch, leaving the text tidies it, and the form always gets `#rrggbb`.

```tsx
import { ColorField } from "@/components/ouro/color-field/color-field";

<ColorField label="Accent color" name="accent" defaultValue="#3366ff" error={errors?.accent} />
<ColorField label="Tag color" value={color} onValueChange={setColor} />
```

- Use `RadioGroup` instead when the colors come from a short fixed list, such as tag colors.

Props (* is required):
- className: string. Layout only: margins, width, grid placement (`mt-4`). Appearance classes warn in development; style fields in your theme.
- defaultValue: string = "#000000". The color the field starts with, and goes back to when its form resets, as hex.
- description: ReactNode. Supporting text under the label, read through `aria-describedby`.
- disabled: boolean. Disables the swatch and the text, and fades the field.
- error: ReadonlyErrorMessages. What is wrong, from your server action or client check. It shows under the field, which gets `aria-invalid`. A message is text or a React node (one with a link); an empty string or array means valid.
- hideLabel: boolean. Hides the label visually; screen readers still read it.
- label*: string. What the color is for ("Accent color"), shown above the field and read as the text input's name. Required: every control needs a name. To hide it visually, keep it and add `hideLabel`.
- name: string. The form field name the color submits under, always as `#rrggbb`.
- onValueChange: ((hex: string) => void). Called with the color as `#rrggbb` when it is picked, or typed as a whole hex.
- pickerLabel: string = "Pick a color". The name of the swatch that opens the system color picker. The swatch is a color input, which can only be named by label text, so Playwright's loose `getByLabel("Color")` also finds it when the field's label is in this name; find the field with `getByLabel("Color", { exact: true })` or `getByRole("textbox", { name: "Color" })`. Translate it with your app.
- ref: Ref<HTMLInputElement>. The hex text input.
- required: boolean. Marks the field required: it gets `aria-required`, and the label a marker. A color always has a value, so it never blocks a submit, even with the text cleared.
- value: string. The color as hex (`#3366ff`, or short `#36f`), when you control it. Pair it with `onValueChange`.

```ts
type ErrorMessage = string | ReactElement;
type ReadonlyErrorMessages = ErrorMessage | readonly ErrorMessage[];
```
