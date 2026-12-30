# portholeView

Generated from the source beside it and installed with it, so the two match.

Decides what the status spot shows, as a pure function of the service's snapshot, its last heartbeat and this clock, so a window, a CLI and a test reach the same answer.

```tsx
import { portholeView } from "@/lib/ouro/porthole-view";

const view = portholeView(source.getSnapshot(), source.lastBeatAt(), Date.now());
view.text; // "Up to date"
```

- Use `portholeStatus` instead for the JSON an agent or a CLI reads, and the `Porthole` component to show it.

One item at a time: the most urgent (`action`, then `error`, `working`, `rest`); on a tie, the newest `since`. At rest it says "Up to date" only while every area was verified within `freshWithinMs` (the area's own, for one the service reads on an interval) and none has been in trouble for `troubleAfterMs`; otherwise the real age of the area verified longest ago ("Updated 4 min ago"). A `rest` item, such as "Version 2.1 is installed", shows over "Up to date" only: past fresh, or unknown, the age line or "Status unknown" wins and the item waits in the open spot's lines; shown with an action, it reads as `action`, since the person has something to press.

Parameters (* is required):
- snapshot*: PortholeSnapshot
- heartbeatAt*: number
- now*: number
- options: PortholeViewOptions = {}

Returns `PortholeView`.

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
interface PortholeAreaView {
  id: string;
  label: string;
  lastVerifiedAt: number | null;
  /** Ms since it was verified, null until verified or when verified at a time too far ahead of this clock. */
  ageMs: number | null;
  /** `ageMs` as words, or null. */
  age: string | null;
  /** How long this area stays fresh after it was verified: its own `freshWithinMs`, or the view's. */
  freshWithinMs: number;
  /** The service's words on how it keeps this area current, or null. */
  note: string | null;
  troubleSince: number | null;
  /** Ms its trouble has lasted, null without trouble or when it began at a time too far ahead of this clock to time. */
  troubleMs: number | null;
  fresh: boolean;
  /** The area's line in the open spot. */
  line: string;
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
type PortholeState = "rest-fresh" | "rest-stale" | "unknown" | "action" | "error" | "working";
type PortholeStatus = "rest" | "working" | "error" | "needs-person" | "unknown";
interface PortholeView {
  state: PortholeState;
  status: PortholeStatus;
  /** The one line shown. */
  text: string;
  /** The item shown, or null when the spot is at rest or unknown. */
  item: PortholeItem | null;
  /** The item that waits behind the line shown: a `rest` item while an area is past fresh or the status is unknown, or an item a stopped heartbeat outranks. Null when nothing waits. */
  waiting: PortholeItem | null;
  /** The lines the open spot shows: the shown item's own, or the waiting item's label and lines, then one per area, then the heartbeat's when it stopped. */
  detail: readonly string[];
  areas: readonly PortholeAreaView[];
  /** The age of the area verified longest ago, null when any area cannot be dated. */
  oldestAgeMs: number | null;
  heartbeatAt: number;
  /** Ms since the last heartbeat, null when it cannot be checked. */
  heartbeatAgeMs: number | null;
  /** Whether the heartbeat is current, and so whether the snapshot can be trusted as live. */
  alive: boolean;
  /** Whether every area is fresh and the heartbeat current, whatever item is shown. */
  fresh: boolean;
  /** The `now` the view was judged at. */
  asOf: number;
  /** What is shown (an item's id, `rest` or `unknown`) and why it wins. */
  priority: { shown: string; why: string };
  /** The earliest time, in ms since the epoch on this clock, at which this view could change with no new snapshot and no new beat: an area's fresh time running out, an age shown reaching its next minute, hour or day, the heartbeat timing out, an area's trouble reaching `troubleAfterMs`, or, while the heartbeat is stopped, a look for its return `heartbeatTimeoutMs` on, since beats do not notify the view. */
  nextChangeAt: number | null;
}
interface PortholeViewOptions {
  /** "Up to date" only while every area was verified within this many ms, or within its own `freshWithinMs`. @default 60_000 */
  freshWithinMs?: number | undefined;
  /** "Status unknown" once the last heartbeat is older than this many ms. @default 5_000 */
  heartbeatTimeoutMs?: number | undefined;
  /** An area whose trouble has lasted this many ms stops counting as fresh, whatever its `lastVerifiedAt`. @default 5_000 */
  troubleAfterMs?: number | undefined;
  /** How far ahead of this clock a time from the service may be before it cannot be checked. @default 1_000 */
  skewToleranceMs?: number | undefined;
  labels?: PortholeLabels | undefined;
}
```

# formatPortholeAge

An age in ms as short English words, rounded down so it never claims more recent than it is: `"less than a minute"`, `"4 min"`, `"3 hr"`, `"1 day"`, `"2 days"`. It never counts seconds, so the words change at most once a minute.

```tsx
import { formatPortholeAge } from "@/lib/ouro/porthole-view";

formatPortholeAge(4 * 60_000 + 59_000); // "4 min"
```

Parameters (* is required):
- age*: number

Returns `string`.

# portholeStatus

The agent read of a view: the stable, versioned JSON an agent reads through the status spot's `status` read and a CLI status command prints, so a person, the window and an agent see one truth. It carries no callbacks, and the item's action only by id: the app declares who may take it.

```tsx
import { portholeStatus } from "@/lib/ouro/porthole-view";

console.log(JSON.stringify(portholeStatus(portholeView(snapshot, heartbeatAt, Date.now()))));
```

- Use `portholeView` instead for everything the window shows, such as the open spot's lines.

Parameters (* is required):
- view*: PortholeView

Returns `PortholeStatusRead`.

```ts
interface PortholeAreaView {
  id: string;
  label: string;
  lastVerifiedAt: number | null;
  /** Ms since it was verified, null until verified or when verified at a time too far ahead of this clock. */
  ageMs: number | null;
  /** `ageMs` as words, or null. */
  age: string | null;
  /** How long this area stays fresh after it was verified: its own `freshWithinMs`, or the view's. */
  freshWithinMs: number;
  /** The service's words on how it keeps this area current, or null. */
  note: string | null;
  troubleSince: number | null;
  /** Ms its trouble has lasted, null without trouble or when it began at a time too far ahead of this clock to time. */
  troubleMs: number | null;
  fresh: boolean;
  /** The area's line in the open spot. */
  line: string;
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
type PortholePriority = "action" | "error" | "working" | "rest";
type PortholeState = "rest-fresh" | "rest-stale" | "unknown" | "action" | "error" | "working";
type PortholeStatus = "rest" | "working" | "error" | "needs-person" | "unknown";
interface PortholeStatusRead {
  version: typeof PORTHOLE_SNAPSHOT_VERSION;
  /** The `now` the view was judged at, in ms since the epoch. */
  asOf: number;
  state: PortholeStatus;
  headline: string;
  /** Whether every area is fresh and the heartbeat current, whatever item is shown. */
  fresh: boolean;
  /** Whether the heartbeat is current, judged at `asOf`. */
  alive: boolean;
  heartbeatAt: number;
  /** Ms from the last beat to `asOf`, null when it cannot be checked. */
  heartbeatAgeMs: number | null;
  /** Each area as the person reads it, with the window it was judged fresh by (`freshWithinMs`) and the service's `note`, null without one. */
  areas: {
    id: string;
    lastVerifiedAt: number | null;
    age: string | null;
    ageMs: number | null;
    freshWithinMs: number;
    note: string | null;
    troubleSince: number | null;
    troubleMs: number | null;
  }[];
  priority: { shown: string; why: string };
  /** The item shown. `action` and `actionLabel` are the person's action, by id and by its words, for the person to press. */
  shown: {
    id: string;
    priority: PortholePriority;
    label: string;
    detail: string[];
    progress: number | null;
    action: string | null;
    actionLabel: string | null;
  } | null;
}
interface PortholeView {
  state: PortholeState;
  status: PortholeStatus;
  /** The one line shown. */
  text: string;
  /** The item shown, or null when the spot is at rest or unknown. */
  item: PortholeItem | null;
  /** The item that waits behind the line shown: a `rest` item while an area is past fresh or the status is unknown, or an item a stopped heartbeat outranks. Null when nothing waits. */
  waiting: PortholeItem | null;
  /** The lines the open spot shows: the shown item's own, or the waiting item's label and lines, then one per area, then the heartbeat's when it stopped. */
  detail: readonly string[];
  areas: readonly PortholeAreaView[];
  /** The age of the area verified longest ago, null when any area cannot be dated. */
  oldestAgeMs: number | null;
  heartbeatAt: number;
  /** Ms since the last heartbeat, null when it cannot be checked. */
  heartbeatAgeMs: number | null;
  /** Whether the heartbeat is current, and so whether the snapshot can be trusted as live. */
  alive: boolean;
  /** Whether every area is fresh and the heartbeat current, whatever item is shown. */
  fresh: boolean;
  /** The `now` the view was judged at. */
  asOf: number;
  /** What is shown (an item's id, `rest` or `unknown`) and why it wins. */
  priority: { shown: string; why: string };
  /** The earliest time, in ms since the epoch on this clock, at which this view could change with no new snapshot and no new beat: an area's fresh time running out, an age shown reaching its next minute, hour or day, the heartbeat timing out, an area's trouble reaching `troubleAfterMs`, or, while the heartbeat is stopped, a look for its return `heartbeatTimeoutMs` on, since beats do not notify the view. */
  nextChangeAt: number | null;
}
```
