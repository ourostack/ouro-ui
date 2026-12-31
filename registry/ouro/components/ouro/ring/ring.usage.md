# Ring

Generated from the source beside it and installed with it, so the two match.

A ring for choosing one of a few ordered options. The chosen option rests at the top.

```tsx
import { Ring } from "@/components/ouro/ring/ring";

<Ring label="Size" options={[
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
]} defaultValue="medium" onValueChange={setSize} />
```

- Use `RadioGroup` instead when the choices should be read and operated as a list, and `Slider` instead for a continuous numeric value.

It's a preview: how it turns and its props may still change in any release.

Props (* is required):
- className: string. Layout only: margins, width and grid placement. Appearance classes warn in development.
- defaultValue: string. The value chosen at first, when the ring keeps its own choice. Defaults to the first option.
- disabled: boolean. Keeps the ring focusable but unavailable to pointer and keyboard input.
- instructionsLabel: string = "Use the up and down arrow keys to choose.". How to choose from the keyboard, read after the name.
- label*: string. What the ring chooses, read as its name. Required: every control needs a name.
- onValueChange: ((value: string) => void). Called with the option's value as it reaches the top. A turn can bring other options to the top on its way and call it for them too, so before you send a choice somewhere slow, wait until the calls stop.
- options*: readonly RingOption[]. The choices in ring order. Give each a distinct value and a label.
- ref: Ref<HTMLDivElement>. The slider control.
- value: string. The chosen value, when the app keeps it. Pair with `onValueChange`.

```ts
interface RingOption {
  /** The value the app keeps when this choice reaches the top. */
  value: string;
  /** The name shown on the ring and announced as the choice. */
  label: string;
}
```
