# Reaction

Generated from the source beside it and installed with it, so the two match.

An emoji button that reports whether it is the person's reaction.

```tsx
import { Reaction } from "@/components/ouro/reaction-ring/reaction";

<Reaction label="Fire" emoji="🔥" mine onPress={() => {}} />
```

- Use `ReactionRing` instead when offering a group of reactions.

Props (* is required):
- disabled: boolean. Whether this reaction is unavailable.
- emoji*: string. The emoji to draw.
- label*: string. Spoken name of the emoji.
- mine: boolean. Whether this is the person's own reaction.
- onPress: ((event: MouseEvent<HTMLButtonElement>) => void). Called once with the original click event.
- ref: Ref<HTMLButtonElement>. The button element.
