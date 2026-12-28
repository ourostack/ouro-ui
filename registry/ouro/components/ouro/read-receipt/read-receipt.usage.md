# ReadReceipt

Generated from the source beside it and installed with it, so the two match.

Who has seen a message, as small faces under it: the first three readers, overlapping, then "+N" for the rest. Screen readers hear it in words ("Seen by Ana Lind, Ben Ito and 2 others"), and the faces are hidden from them.

```tsx
import { ReadReceipt } from "@/components/ouro/read-receipt/read-receipt";

<Message role="user" name="You" footer={<ReadReceipt readers={seenHere.map((person) => ({ name: person.name, src: person.photoUrl }))} />}>
  On my way.
</Message>
```

- Use `AvatarGroup` instead for who is in something, and `ThreadSummary` for who replied in a thread.

Pass it to `Message`'s `footer`, under the last message each person has seen, so the faces move down as people read.

Props (* is required):
- className: string. Layout only: margins (`ms-auto`). Appearance classes warn in development.
- label: ((names: readonly string[]) => string) = "Seen by" the first two names, then the rest's count ("and 2 others"). What screen readers hear, from the readers' names, for other languages.
- readers*: readonly AvatarMember[]. Who has seen the message, not counting its writer, in the order they saw it. The first three show as small faces (16px: their picture, or one initial in their own hue), overlapping, and a "+N" after them counts the rest. With nobody, it shows no faces and holds the faces' height, so a reader's arrival does not move the messages above it.
- ref: Ref<HTMLSpanElement>. Reaches the rendered element.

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
