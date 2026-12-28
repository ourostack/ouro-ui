# usePerson

Generated from the source beside it and installed with it, so the two match.

One person from a cache made with `createPeopleCache`, for a component that shows them, such as an avatar or a message's author: their entry, read while the component shows it and again whenever it runs out. Pass `null` or `undefined` while the id is not known; the entry is then `unknown`, and nothing is read. The server renders the `unknown` entry, and so does hydration, before the cache's entry replaces it.

```tsx
import { usePerson } from "@/lib/ouro/use-person";

const photo = usePerson(photos, message.authorId);
const name = usePerson(names, message.authorId);
return <Avatar name={name.value ?? message.authorName} src={photo.value} />;
```

Parameters (* is required):
- cache*: PeopleCache<T>
- id*: string | null | undefined

Returns `PersonEntry<T>`.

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
interface PersonEntry<T> {
  status: "unknown" | "queued" | "reading" | "found" | "missing" | "waiting";
  value: T | undefined;
  retryAt: number | undefined;
}
```
