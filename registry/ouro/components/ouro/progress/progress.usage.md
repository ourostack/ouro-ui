# Progress

Generated from the source beside it and installed with it, so the two match.

A bar that shows how far along a task is, or that it is under way when you can't tell. It is a labeled `progressbar`, so screen readers hear the label and the value.

```tsx
import { Progress } from "@/components/ouro/progress/progress";

<Progress label="Uploading photos" value={40} showValue />
<Progress label="Importing recipes" value={null} />
```

- Use `Spinner` instead for a short wait with no measurable progress, and `Skeleton` to hold the place of content that is loading.

Props (* is required):
- className: string. Layout only: margins, width, grid placement (`mt-4`, `max-w-sm`). Appearance classes warn in development; use `tone`.
- format: Intl.NumberFormatOptions. How the value is written, for `showValue` and screen readers: `{ style: "unit", unit: "megabyte" }`. In the reader's locale once the page has hydrated; en-US in the server's HTML and during hydration, since the server cannot know the reader's.
- hideLabel: boolean. Hides the label visually; screen readers still use it.
- id: string. The progress bar's id, for `aria-describedby` or `aria-controls` elsewhere on the page.
- indeterminateText: string = "Loading". What screen readers say for the value while it is `null`, that the work is under way. Translate it with the rest of your interface.
- label*: string. What is in progress: "Uploading photos". It names the bar for screen readers.
- max: number = 100. The value at the end of the bar, when the work is done.
- min: number = 0. The value at the start of the bar.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- showValue: boolean. Shows the value beside the label, as a percentage unless `format` says otherwise.
- size: "default" | "thin" = "default". How tall the bar is: `"thin"` is a hairline, for under a list header or the edge of a panel; the default is the usual bar. The label and value stay as they are, and a thin bar is still a `progressbar` with its name.
- tone: "primary" | "secondary" | "destructive" | "success" | "warning" = "primary". Color role from the theme for the filled part, named after its token. `secondary` is the muted foreground.
- value*: number | null. How far along the work is, from `min` to `max`. `null` while you don't know: the bar is indeterminate and slides instead of filling.
