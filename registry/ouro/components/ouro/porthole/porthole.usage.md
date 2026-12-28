# Porthole

Generated from the source beside it and installed with it, so the two match.

The status spot: a small round window with one line about how current the app's data is, which opens into the facts behind it. It shows one item at a time, an action over an error over working over rest; at rest it says "Up to date" only while every area was verified within its `freshWithinMs`, otherwise the real age, and "Status unknown" when an area was never verified or the service's heartbeat stops.

```tsx
import { Porthole } from "@/components/ouro/porthole/porthole";

<Porthole source={statusSource} label="Status" onAction={(item, id) => service.act(item.id, id)} onDismiss={(item) => service.dismiss(item.id)} />
```

- Use `SyncStatus` instead for where one document's own changes are, and `toast()` to confirm a single action.

Props (* is required):
- className: string. Layout only: margins, placement (`ms-auto`). Appearance classes warn in development.
- defaultOpen: boolean = false. Starts open, showing the detail lines, as on a page about the app's status.
- floating: boolean. Draws the pill as glass that floats over scrolling content, the way a calling app's composer floats over its messages: translucent, blurred and softly shadowed, with the theme's rounded corners, so a row passing under the pill is still visible through it. It turns solid, with a defined edge and no blur, under reduced transparency and under forced colours.
- freshWithinMs: number = 60_000. How recently, in ms, the areas must have been verified for "Up to date", unless an area sets its own `freshWithinMs`.
- heartbeatTimeoutMs: number = 5_000. "Status unknown" once the last beat is older than this many ms.
- label*: string. The status spot's name for screen readers, such as `"Status"`.
- labels: PortholeWords. Words for other languages.
- onAction: ((item: PortholeItem, actionId: string) => void). Called when the person presses the shown item's action, with the item and the action's id. Pass it to the service, which changes or removes the item: Porthole never changes an item itself.
- onDismiss: ((item: PortholeItem) => void). Called when the person dismisses a `dismissable` item. Pass it to the service, which removes the item.
- quiet: boolean = true. At rest and fresh, shows the light alone and the words on hover or focus, in the same room, so nothing moves. Pass `false` to keep the words showing. The spot's name holds them while they are unseen.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- side: "top" | "bottom" = "bottom". Where the detail lines open: under the spot, or over it for a spot at the foot of a column.
- source*: PortholeSource | PortholeFixed. Where the status comes from: the app's mirror of its service (`getSnapshot`, `subscribe` and `lastBeatAt`), or a fixed `{ snapshot, lastBeatAt }`.
- troubleAfterMs: number = 5_000. An area in trouble for this many ms stops counting as fresh.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.

```ts
interface PortholeArea {
  lastVerifiedAt: number | null;
  troubleSince: number | null;
  /** The area's name in the open spot's lines. @default its key */
  label?: string | undefined;
  /** How long this area stays fresh after it was verified, in ms, in place of the view's `freshWithinMs`: for an area the service reads on an interval rather than hears pushed, the interval plus a margin measured from how long a read takes (`5 * 60_000 + margin` for one read every five minutes). */
  freshWithinMs?: number | undefined;
  /** The service's few words on how it keeps this area current, such as `"every 5 min"` or `"live"`, for the area's line. */
  note?: string | undefined;
}
interface PortholeFixed {
  snapshot: PortholeSnapshot;
  lastBeatAt: number;
}
interface PortholeItem {
  id: string;
  priority: PortholePriority;
  label: string;
  detail?: readonly string[] | undefined;
  progress?: number | undefined;
  action?: PortholeItemAction | undefined;
  dismissable?: boolean | undefined;
  since: number;
}
interface PortholeItemAction {
  id: string;
  label: string;
}
interface PortholeLabels {
  /** At rest and fresh. @default "Up to date" */
  fresh?: string | undefined;
  /** At rest with an area past fresh, given the oldest area's age (`"4 min"`). @default (age) => `Updated ${age} ago` */
  stale?: ((age: string) => string) | undefined;
  /** When the spot cannot vouch for anything. @default "Status unknown" */
  unknown?: string | undefined;
  /** An age in ms as words (`"less than a minute"`, `"4 min"`, `"3 hr"`, `"2 days"`). @default formatPortholeAge */
  age?: ((ms: number) => string) | undefined;
  /** A line in the open spot for an area past fresh, given its label, its age (null until verified, or when not checkable), how long its trouble has lasted (null without trouble) and the area's `note` (null without one). @default `${label}: verified ${age} ago`, or `not verified yet`, then `, in trouble for ${trouble}` and `, ${note}` */
  area?: ((label: string, age: string | null, trouble: string | null, note: string | null) => string) | undefined;
  /** A fresh area's line in the open spot, given its label, its age (null while it was verified within the last minute, which reads as "just now") and the area's `note` (null without one). @default `${label}: verified just now`, or `verified ${age} ago`, then `, ${note}` */
  areaFresh?: ((label: string, age: string | null, note: string | null) => string) | undefined;
  /** The open spot's line when the heartbeat stopped, given how long ago the last beat was (null when not checkable). */
  silent?: ((age: string | null) => string) | undefined;
}
type PortholePriority = "action" | "error" | "working" | "rest";
interface PortholeSnapshot {
  version: typeof PORTHOLE_SNAPSHOT_VERSION;
  items: readonly PortholeItem[];
  areas: Readonly<Record<string, PortholeArea>>;
}
interface PortholeSource {
  getSnapshot(): PortholeSnapshot;
  subscribe(listener: () => void): () => void;
  lastBeatAt(): number;
}
interface PortholeWords extends PortholeLabels {
  /** The name of the button that dismisses an item. @default "Dismiss" */
  dismiss?: string | undefined;
}
```
