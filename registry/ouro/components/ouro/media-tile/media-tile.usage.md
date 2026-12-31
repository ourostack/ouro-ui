# MediaTile

Generated from the source beside it and installed with it, so the two match.

A tile for one live picture in a call: a person's camera, their photo when the camera is off, or a shared screen. Pass your `<video>` as children; MediaTile renders no media itself. Over the picture it draws a name plate in the bottom start corner, with a crossed-out microphone while the person is muted and "Presenting" after the name, a raised hand and a poor-connection glyph in the top start corner, and the speaking ring.

```tsx
import { MediaTile } from "@/components/ouro/media-tile/media-tile";

<MediaTile name="Mara Lind" speaking={isSpeaking} muted={isMuted} avatar={{ src: photoUrl }} onVisibilityChange={subscribe}>
  <video ref={attachStream} autoPlay playsInline muted />
</MediaTile>
<MediaTile name="Theo Okafor" source="screen" presenting ring={false}>
  <video ref={attachShare} autoPlay playsInline muted />
</MediaTile>
```

- Use `Avatar` instead for a person without live media, and `AspectRatio` for plain media.

The tile reads as one sentence: "Mara Lind, speaking, camera on, hand raised". It is a group with that name, and nothing in it is read again. The ring is an inset box-shadow over the picture, so it never moves the layout. It has two states, speaking or not, held for `hysteresis` and eased between over `--ouro-duration-fast`; it never throbs with the voice. With reduced motion it is steady on or off, and under forced colours it is an outline.

Props (* is required):
- actions: ReactNode. The tile's own controls, such as a `Menu` with Pin, Spotlight and Remove, in the top end corner after the Pin toggle. They show while the pointer is over the tile or focus is in it, and always on a touch screen.
- avatar: MediaTileAvatar. The person's photo, shown in place of the picture: Avatar's props, such as `{ src, idForColor }`. Without it the photo is their initials. It grows with the tile unless you pass `size`.
- cameraOn: boolean. Whether the person's camera is on. While it is off the tile shows their photo, or their initials, from `avatar`. Defaults to whether there are `children`.
- children: ReactNode. The picture: your `<video>` (or `<canvas>`, or `<img>`), which fills the tile.
- className: string. Layout only: width, grid placement, another shape (`aspect-square`, `h-full`). The tile is 16:9 and as wide as its container by default. Appearance classes warn in development; set `--ouro-media-tile-ring` for the ring's colour.
- connection: "good" | "fair" | "poor" = "good". How well the person's media is getting through. `poor` shows a glyph in the top start corner and is read as "poor connection"; `good` and `fair` show nothing, since a fair connection still carries the call.
- fit: "cover" | "contain". How the picture fills the tile: `cover` crops it to fill (a camera), `contain` shows all of it with bars (a share). Defaults to `cover` for a camera and `contain` for a screen.
- handRaised: boolean. Whether the person's hand is up: a hand in the top start corner, and "hand raised" in the sentence.
- hysteresis: MediaTileHysteresis = { on: 300, off: 600 }. How long, in milliseconds, someone must speak before the ring comes on (`on`), and be quiet before it goes (`off`). The ring eases between the two states and never throbs with the voice.
- labels: Partial<MediaTileLabels>. The words the tile is read in, and its controls' names. Pass the ones you translate; the rest stay English.
- muted: boolean. Whether the person is muted: a crossed-out microphone on the name plate, and "muted" in the sentence.
- name*: string. Who is in the tile: "Mara Lind". The name plate shows it, its photo's initials come from it, and it starts the sentence screen readers hear. Required, so no tile is silent.
- onPinnedChange: ((pinned: boolean) => void). Shows a Pin toggle in the tile's top end corner, with `data-ax-action="pin"`, and is called with the new state when it is pressed. Pinning changes only the person's own view.
- onVisibilityChange: ((visible: boolean, width: number, height: number) => void). Called with whether the tile can be seen and its size in CSS pixels, rounded up, whenever either changes, so you can stop receiving a picture nobody sees and ask for a picture size at or above the tile's (multiply by `devicePixelRatio` for device pixels).
- paused: boolean | string. The picture is paused (your app stopped receiving it, to save bandwidth or power): the tile shows the photo with a pause glyph.
- pinned: boolean. Whether the tile is pinned: a pin on the name plate (or the Pin control pressed), and "pinned" in the sentence.
- presenting: boolean. Whether the person is presenting: "Presenting" after the name on the name plate, and in the sentence.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- ring: boolean = true. Whether to draw the speaking ring. Pass `ring={false}` for a stage tile, which already says who is speaking; the sentence still says "speaking".
- source: "camera" | "screen" = "camera". Where the picture comes from: `camera`, or `screen` for a shared screen or window, which is read as "shared screen" and is never cropped.
- speaking: boolean. Whether the person is speaking now: the app's speaker detection. The ring and the sentence follow it after `hysteresis`, so a cough doesn't flash the ring.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.

```ts
type AvatarAgent = "as-person" | "own";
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
interface AvatarNoPresenceProps {
  /** Leave it out for no dot; pass it with `presenceLabel` to show one. */
  presence?: undefined;
  /** Read only with `presence`. */
  presenceLabel?: string | undefined;
}
interface AvatarOwnProps {
  /** The person's or thing's name. Screen readers hear it, and the initials come from it (the first letters of the first and last words) until the image loads, or when it fails. Required, so no avatar is silent. */
  name: string | null;
  /** Marks that an agent acted, with a small sparkle on the upper end corner, and says which kind after the name ("Ana Lind, agent acting as the person"): `"as-person"` and `"own"` draw different marks, so the kind is not told by color alone. */
  agent?: AvatarAgent | undefined;
  /** What screen readers hear while `name` is `null`, for other languages. @default "Name loading" */
  nameLoadingLabel?: string | undefined;
  /** The image URL. Until it loads, and if it fails, the initials show. */
  src?: string | undefined;
  /** What screen readers hear, when it should differ from `name`. Pass `alt=""` when the name is already written next to the avatar, so it isn't read twice. */
  alt?: string | undefined;
  /** The letters to show instead of the ones taken from `name`, such as "AnL". Like the initials taken from `name`, they are drawn (CSS generated content), not written as text. */
  initials?: string | undefined;
  /** An icon to show in place of the initials, such as a calendar for a meeting or a note for notes to self. It is decorative: the avatar's label stays `name`. */
  icon?: ReactNode | undefined;
  /** `"circle"` for a person (a squircle), `"square"` for a team, a channel, an app or a bot (a squircle with a second edge peeking out behind it, and no presence dot), `"agent"` for an AI agent (a less-rounded tile, white in light mode, with the glyph in its own color and no presence indicator). @default "circle" */
  shape?: AvatarShape | undefined;
  /** A group chat's members, which draw the avatar as the group: the person's squircle cut into slices, one per member shown, with a gap between them that lets what lies behind show through. */
  members?: readonly AvatarMember[] | undefined;
  /** The words screen readers hear after a group's name, for other languages, from its members' names. @default "group chat with" the first two names, then the rest's count ("and 2 others") */
  membersLabel?: ((names: readonly string[]) => string) | undefined;
  /** How the initials are colored. `"colorful"` picks one of eight hues from `idForColor` (else `name`), so the same person always gets the same one, and the initials keep at least 4.5:1 against it in light and dark. @default "colorful" */
  color?: AvatarColor | undefined;
  /** What `color="colorful"` picks the hue from, when it should not be `name`: a stable id, so people who share a name can differ and a rename keeps the color. */
  idForColor?: string | undefined;
  /** 24, 32, 40, 48, 64, 72 or 112px (`2xl` and `3xl` for profile pages); the initials and the presence dot grow with it. Inside an `AvatarGroup`, the group's size applies. @default "md" */
  size?: AvatarSize | undefined;
  /** Layout only: margins, grid placement (`ms-2`). Appearance classes warn in development; use `size`. */
  className?: string | undefined;
  ref?: Ref<HTMLSpanElement> | undefined;
}
type AvatarPresence =
  | "available"
  | "busy"
  | "away"
  | "do-not-disturb"
  | "offline"
  | "out-of-office"
  | "available-out-of-office"
  | "busy-out-of-office"
  | "do-not-disturb-out-of-office"
  | "unknown";
interface AvatarPresenceProps {
  /** The person's presence, as a dot on the lower end corner. Each state has its own shape and a named tone (available: success; busy and do not disturb: destructive; away: warning; offline: muted; out of office: primary). */
  presence: AvatarPresence;
  /** What the dot says, such as "Busy" or "In a meeting": screen readers hear it after the name ("Ana Lind, Busy"). Required with `presence`, so no dot is silent. */
  presenceLabel: string;
}
type AvatarProps = Omit<HTMLAttributes<HTMLSpanElement>, keyof AvatarOwnProps | "presence" | "presenceLabel" | "role"> &
  AvatarOwnProps &
  (AvatarPresenceProps | AvatarNoPresenceProps);
type AvatarShape = "circle" | "square" | "agent";
type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl" | "2xl" | "3xl";
type MediaTileAvatar = Pick<AvatarOwnProps, "src" | "initials" | "icon" | "shape" | "color" | "idForColor" | "size">;
interface MediaTileHysteresis {
  /** Milliseconds of speaking before the ring comes on. @default 300 */
  on?: number | undefined;
  /** Milliseconds of quiet before the ring goes. @default 600 */
  off?: number | undefined;
}
interface MediaTileLabels {
  /** Read while the speaking ring is on: "speaking". */
  speaking: string;
  /** Read while the person is muted: "muted". It is also the muted glyph's tooltip. */
  muted: string;
  /** Read while the camera is on: "camera on". */
  cameraOn: string;
  /** Read while the camera is off: "camera off". */
  cameraOff: string;
  /** Read for a tile whose picture is a shared screen: "shared screen". */
  screen: string;
  /** Read while the picture is paused, when `paused` gives no reason of its own: "video paused". */
  paused: string;
  /** Read while the person's hand is up: "hand raised". It is also the hand's tooltip. */
  handRaised: string;
  /** Read while the connection is poor: "poor connection". It is also the glyph's tooltip. */
  poorConnection: string;
  /** Read, and shown on the name plate after the name, while the person presents: "presenting". */
  presenting: string;
  /** Read while the tile is pinned: "pinned". */
  pinned: string;
  /** The word the Pin control's name starts with; the tile adds the person's name ("Pin Mara Lind"), and it stays the same pinned or not (it is a toggle): "Pin". */
  pin: string;
}
```
