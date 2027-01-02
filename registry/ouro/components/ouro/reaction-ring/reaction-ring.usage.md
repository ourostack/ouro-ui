# ReactionRing

Generated from the source beside it and installed with it, so the two match.

A button that opens reactions around decorative content, or in a scrolling panel when space is short.

```tsx
import { ReactionRing } from "@/components/ouro/reaction-ring/reaction-ring";

<ReactionRing label="React" reactions={[{ id: "fire", label: "Fire", emoji: "🔥" }]} onPress={(id) => console.log(id)} />
```

- Use `Reaction` instead when offering a single reaction.

Props (* is required):
- centre: ReactNode. Decorative content at the centre of the disc.
- closeLabel: string = "Close". Names the close button.
- disabled: boolean. Disables the trigger and closes an open ring.
- label*: string. Names both the trigger and the open dialog.
- onPress: ((id: string, event: MouseEvent<HTMLButtonElement>) => void). Called once with the reaction's id and original click event.
- open: boolean. Opens the ring on its first render only.
- reactions*: readonly ReactionItem[]. Reactions in clockwise order, starting at the top.

```ts
interface ReactionItem {
  /** Stable identifier returned with a press. */
  id: string;
  /** Spoken name of the emoji. */
  label: string;
  /** The emoji to draw. */
  emoji: string;
  /** Whether this is the person's own reaction. */
  mine?: boolean | undefined;
  /** Whether this reaction is unavailable. */
  disabled?: boolean | undefined;
}
```
