# TypingIndicator

Generated from the source beside it and installed with it, so the two match.

The line under a chat that says who is writing: their faces, pulsing dots and "Ned Land is writing…". It is a polite status region, so screen readers hear the words once each time the writers change, and the faces and dots are hidden from them. The dots only fade, so reduced motion keeps them.

```tsx
import { TypingIndicator } from "@/components/ouro/typing-indicator/typing-indicator";

<TypingIndicator people={writers.map((person) => ({ name: person.name, src: person.photoUrl }))} />
```

- Use `Message`'s `streaming` instead for a reply that is already on its way in the chat, such as an AI agent's, and `AgentPresence` for what an agent is doing.

Put it between a `MessageList` and its `Composer`.

Props (* is required):
- className: string. Layout only: margins and padding (`px-4`). Appearance classes warn in development.
- label: ((names: readonly string[]) => string) = one name "is writing…", two "are writing…", then "Several people are writing…". The words, from the writers' names, for other languages. It is not called when nobody is writing.
- people*: readonly AvatarMember[]. Who is writing now, not counting the reader, in the order they started. Each of the first three shows as a small face (their picture, or one initial in their own hue) beside pulsing dots and the words: "Ned Land is writing…", "Ned Land and Conseil are writing…", then "Several people are writing…". Pass an empty list when nobody is: the line stays, one line tall and empty, so the chat above it never moves.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.

```ts
type AvatarColor = "colorful" | "brand" | "neutral";
interface AvatarMember {
  /** The member's name: their initial comes from it, and screen readers hear it in the group's name. */
  name: string;
  /** The member's picture. Until it loads, and if it fails, their initial shows in their hue. */
  src?: string | undefined;
  /** What their hue is picked from, when it should not be `name`, as Avatar's `idForColor`. */
  idForColor?: string | undefined;
  /** The letters to take their initial from, when it should not come from `name`. */
  initials?: string | undefined;
  /** A decorative icon to show instead of the member's initials, as Avatar's `icon` does. A one-to-one chat shows it until the member's picture loads; multi-member slices ignore it. */
  icon?: ReactNode | undefined;
  /** The member's color mode. In a one-to-one chat it overrides Avatar's `color`; multi-member slices ignore it. The colorful mode picks from `idForColor` or their name. */
  color?: AvatarColor | undefined;
}
```
