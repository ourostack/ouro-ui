# createPeopleCache

Generated from the source beside it and installed with it, so the two match.

A cache of people's names, photos or profiles for an app's avatars and message names, read from your service in batches. A person asked for again while their read is queued or under way joins that read. A person the service has nothing for is kept as `missing` until `missingFor` runs out, so they are not asked about on every load. When the service fails, every read pauses, and the people in that read are asked again after it; the pause starts at `pauseFor` and doubles with each round that fails, up to `longestPause`, however many reads fail in a round.

```tsx
import { createPeopleCache } from "@/lib/ouro/people-cache";

const photos = createPeopleCache<string>({
  read: async (ids) => {
    const entries = await Promise.all(ids.map(async (id) => {
      const response = await fetch(`/api/people/${id}/photo`);
      if (!response.ok) return [id, readFailure(response.status)] as const;
      return [id, { value: URL.createObjectURL(await response.blob()) }] as const;
    }));
    return Object.fromEntries(entries);
  },
  storage: webStorage("people-photos"),
});
```

Use one cache per kind of thing (names, photos), made once outside your components, and read it with `usePerson` in React or `get`, `load` and `watch` elsewhere.

Parameters (* is required):
- options*: PeopleCacheOptions<T>

Returns `PeopleCache<T>`.

```ts
interface PeopleCache<T> {
  /** Where the person stands now, without reading anything. The same object until it changes. */
  get(id: string): PersonEntry<T>;
  /** Reads the person unless they are fresh, and resolves once they are found, missing or waiting. */
  load(id: string): Promise<PersonEntry<T>>;
  /** Keeps the person read while it is watched: now, unless they are fresh, and again whenever their entry runs out. `onChange` runs when their entry changes. Returns the function that stops watching. */
  watch(id: string, onChange: () => void): () => void;
  /** Stores a value the app already has for the person, such as a name that came with a message. */
  set(id: string, value: T): void;
}
interface PeopleCacheOptions<T> {
  /** Reads a batch of people from the service: a result for each id it has an answer for, or a rejection when the service failed. An id the result leaves out is `"missing"`. */
  read: (ids: string[]) => Promise<Record<string, PersonRead<T>>>;
  /** Where to keep what was read between visits. Leave it out to keep it in memory only. */
  storage?: PeopleCacheStorage<T> | undefined;
  /** The limit on ids in one call to `read`. @default 50 */
  batchSize?: number | undefined;
  /** How long a person found stays fresh, in ms. @default 604_800_000 */
  foundFor?: number | undefined;
  /** How long a person the service had nothing for stays fresh, in ms, before they are asked about again. @default 86_400_000 */
  missingFor?: number | undefined;
  /** How long reads wait after the service fails, in ms. The pause doubles with each round of reads that fails, up to `longestPause`, and a read that succeeds, even one that finds nothing, starts it from `pauseFor` again. @default 15_000 */
  pauseFor?: number | undefined;
  /** The longest the pause grows to by doubling after the service fails, in ms, the first pause included when `pauseFor` is longer. A service's `retryAfterMs` is honoured as given, even when it is longer than this. @default 600_000 */
  longestPause?: number | undefined;
}
interface PeopleCacheStorage<T> {
  load(): Record<string, StoredPerson<T>> | null | undefined | Promise<Record<string, StoredPerson<T>> | null | undefined>;
  save(changes: Record<string, StoredPerson<T>>): void | Promise<void>;
}
interface PersonEntry<T> {
  status: "unknown" | "queued" | "reading" | "found" | "missing" | "waiting";
  value: T | undefined;
  retryAt: number | undefined;
}
type PersonRead<T> = { value: T } | "missing" | "failed";
type StoredPerson<T> = { value: T; at: number } | { missing: true; at: number };
```

# readFailure

Whether a failed read's HTTP status is the service's (`"failed"`: no answer, signed out, throttled, timed out or failing, so every read waits) or this person's (`"missing"`: the service refused them alone, so they are kept as missing and no one waits).

```tsx
import { readFailure } from "@/lib/ouro/people-cache";

if (!response.ok) return [id, readFailure(response.status)];
```

Parameters (* is required):
- status*: number | undefined

Returns `"missing" | "failed"`.

# webStorage

Storage for `createPeopleCache` in `localStorage`, or another `Storage`, under one key. A full or unreadable store leaves the cache working from memory.

```tsx
import { webStorage } from "@/lib/ouro/people-cache";

const names = createPeopleCache<string>({ read: readNames, storage: webStorage("people-names") });
```

Parameters (* is required):
- key*: string
- store: Storage = localStorage

Returns `PeopleCacheStorage<T>`.

```ts
interface PeopleCacheStorage<T> {
  load(): Record<string, StoredPerson<T>> | null | undefined | Promise<Record<string, StoredPerson<T>> | null | undefined>;
  save(changes: Record<string, StoredPerson<T>>): void | Promise<void>;
}
type StoredPerson<T> = { value: T; at: number } | { missing: true; at: number };
```
