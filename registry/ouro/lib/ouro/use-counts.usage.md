# createUseCounts

Generated from the source beside it and installed with it, so the two match.

Counts, from real use, the moments a person got stuck, so an agent has evidence from people's use. Counts only, and off by default: nothing is recorded until you call `enable()`, nothing leaves the page unless your own `onReport` sends it, and a report has no field for content or an identifier. Ouro UI has no collector and this reads and writes no storage, cookie or network.

```tsx
import { createUseCounts } from "@/lib/ouro/use-counts";

const counts = createUseCounts({ onReport: (report) => myAnalytics.send(report) });
if (userAgreedToCounts) counts.enable();
counts.record("disabled-press", { screen: "checkout", part: "pay-button" });
counts.flush();
```

- Use Ouro check's `--handoff` kit instead when you can put a person in front of the app.

Use it when you want evidence of where people get stuck in a shipped app.

Parameters (* is required):
- options: UseCountsOptions = {}

Returns `UseCounts`.

```ts
interface UseCountReport {
  /** The UTC day, as `2026-11-19`. */
  day: string;
  counts: { moment: UseMoment; screen: string; part: string; count: number }[];
}
interface UseCounts {
  /** Turns counting on. It starts off, so a counter you leave alone counts nothing. */
  enable(): void;
  /** Turns counting off and drops what it held. */
  disable(): void;
  /** Whether counting is on. */
  readonly enabled: boolean;
  /** Counts one moment on a screen and part, such as `{ screen: "checkout", part: "coupon-field" }`. Pass fixed names from your code, not text from a person. */
  record(moment: UseMoment, where: { screen: string; part: string }): void;
  /** Hands the counts to `onReport` (when given), returns them and starts a fresh tally. Empty when the counter counted nothing. */
  flush(): UseCountReport;
}
interface UseCountsOptions {
  /** Where a report goes when you call `flush()`: your own analytics, a log or a file. Ouro UI only returns the report; your code sends it. Leave it out and `flush()` only returns the report. */
  onReport?: ((report: UseCountReport) => void) | undefined;
  /** The clock, for tests. @default Date.now */
  now?: (() => number) | undefined;
}
type UseMoment = "field-error-left" | "confirm-cancelled" | "undo-after-press" | "disabled-press" | "dialog-dismissed" | "search-empty" | "repeated-press";
```
