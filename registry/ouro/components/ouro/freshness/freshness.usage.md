# Freshness

Generated from the source beside it and installed with it, so the two match.

How old the data on screen is, and whether the app's cache is fetching it again: "Updated 3 minutes ago", with a small icon that turns while it refreshes. The data stays in view while the refresh runs, so the line is the only thing that changes. The icon keeps its room while idle, so the line holds its width. The age keeps itself current. The root carries `data-ouro-refreshing` and holds a `<time>` with the exact instant, so an agent reads what the person sees. The app's cache stores the data and says when it was fetched; Freshness draws what it reports.

```tsx
import { Freshness } from "@/components/ouro/freshness/freshness";

<Freshness updatedAt={query.dataUpdatedAt} refreshing={query.isFetching} />
```

- Use `SyncStatus` instead for where the person's own changes are, and `RelativeTime` for the age of a single item.

Props (* is required):
- className: string. Layout only: margins, placement (`mt-3`). Appearance classes warn in development.
- labels: FreshnessLabels. The words, for another language.
- locale: Intl.LocalesArgument = the reader's. The language and region of the age.
- ref: Ref<HTMLSpanElement>. Reaches the rendered element.
- refreshing: boolean = false. `true` while the app's cache fetches again and the old data still shows. A small icon turns and the root carries `data-ouro-refreshing`.
- updatedAt*: Date | string | number. When the data on screen was last fetched: a `Date`, an ISO string or a timestamp in milliseconds. The app's cache reports it.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.

```ts
interface FreshnessLabels {
  /** The age line, with `{age}` where the time goes ("3 minutes ago"). @default "Updated {age}" */
  updated?: string | undefined;
  /** What screen readers hear while the app's cache refreshes. @default "Refreshing" */
  refreshing?: string | undefined;
}
```
