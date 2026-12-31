# OtpField

Generated from the source beside it and installed with it, so the two match.

A one-time code entry on the Field contract: one slot per character, with focus that moves as the person types, a whole code pasted at once, and `autoComplete="one-time-code"` so phones offer the code from a text message. Pass `label`, `length`, and `error` from your server action; `onValueComplete` or `autoSubmit` act when every slot is filled.

```tsx
import { OtpField } from "@/components/ouro/otp-field/otp-field";

<OtpField label="Verification code" name="code" length={6} autoSubmit error={errors?.code} />
<OtpField label="Recovery code" validationType="alphanumeric" length={8} groupSize={4} />
```

- Use `TextField` with `inputMode="numeric"` instead for a number with no fixed length, and `TextField type="password"` for a password.

In a right-to-left page (`dir="rtl"`) the slots run from the right, and ArrowLeft moves to the next.

Props (* is required):
- autoComplete: string = "one-time-code". Autofill for the first slot. The default lets phones offer a code from a text message.
- autoSubmit: boolean. Submits the form when every slot is filled.
- className: string. Layout only: margins, width, grid placement (`mt-4`). Appearance classes warn in development; style fields in your theme.
- defaultValue: string. The code the field starts with, when it keeps its own state.
- description: ReactNode. Supporting text under the label ("We sent it to your phone"), read through `aria-describedby`.
- disabled: boolean. Disables every slot and fades the field.
- error: ReadonlyErrorMessages. What is wrong ("That code has expired"), from your server action or client check. It shows under the slots, which get `aria-invalid`. A message is text or a React node (one with a link); an empty string or array means valid.
- groupSize: number. Shows the slots in groups of this many, with a dash between groups: `groupSize={3}` reads `123-456`.
- hideLabel: boolean. Hides the label visually; screen readers still read it.
- label*: string. What the code is ("Verification code"), shown above the slots and read as the first slot's name. Required: every control needs a name. To hide it visually, keep it and add `hideLabel`.
- length: number = 6. How many characters the code has: one slot each.
- mask: boolean. Hides the characters as dots, as a password field does.
- name: string. The form field name the whole code submits under.
- onValueChange: ((value: string) => void). Called with the code as the person types, pastes or deletes.
- onValueComplete: ((value: string) => void). Called with the code when every slot is filled.
- readOnly: boolean. Shows the code without letting the person change it.
- ref: Ref<HTMLDivElement>. The slots' group element (`role="group"`).
- required: boolean. The code must be filled before the form submits.
- slotLabel: ((position: number, length: number) => string) = (position, length) => `Character ${position} of ${length}`. The name of each slot after the first (the first takes `label`). Translate it with your app.
- validationType: "numeric" | "alpha" | "alphanumeric" = "numeric". Which characters the slots take. Others are dropped as the person types or pastes. `numeric` brings up the number keyboard on phones.
- value: string. The code, when you control it. Pair it with `onValueChange`.

```ts
type ErrorMessage = string | ReactElement;
type ReadonlyErrorMessages = ErrorMessage | readonly ErrorMessage[];
```
