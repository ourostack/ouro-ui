# LiveCaptions

Generated from the source beside it and installed with it, so the two match.

A caption band for a live call or video: what people are saying, as they say it. Each line is the speaker's first name in a light tint of the brand colour, then their words. Words that may still change are muted and turn white when final, in place, without the line moving.

```tsx
import { LiveCaptions } from "@/components/ouro/live-captions/live-captions";

<LiveCaptions label="Captions" hideLabel lines={[{ id: "1", speaker: "Mara Lind", text: "Shall we start?", final: true }]} />
<LiveCaptions label="Captions" lines={lines} size="lg" announce={readAloud} />
<LiveCaptions label="Captions" lines={[]} unavailable="Captions aren't available in this meeting" />
```

- Use `Toaster` instead for a passing notice, `Text` for subtitles that don't change, and `MessageList` for a transcript the person can scroll back through.

The band is a solid, translucent black fill with rounded corners and no blur, so it reads over any picture; put it in its own space under the pictures, never over a face. It is always `maxLines` lines tall, two by default, so the layout never jumps as captions come and go; the newest words sit on the last line, and older lines slide up and off the top (with reduced motion they move at once). Resized, or given a new `size` or `maxLines`, the lines take their new places without a slide. Lines wholly over the top edge are hidden from screen readers too.

Props (* is required):
- announce: boolean = false. Reads final lines aloud to screen readers. Off by default, because captions read aloud talk over the call: turn it on when the person asks for captions read aloud.
- className: string. Layout only: width, margins, placement (`max-w-*`, `mx-auto`). Appearance classes warn in development; use `size`.
- hideLabel: boolean. Hides the label visually; screen readers still use it.
- id: string. The band's id, for `aria-describedby` or `aria-controls` elsewhere on the page.
- label*: string. What the band is: "Captions". It names the band for screen readers.
- lines*: readonly LiveCaptionLine[]. The caption lines, in the order they were said. Feed it as the words come: add a line when someone starts speaking, replace it by its `id` as its words grow, and mark it `final` when they are settled. The band shows the newest lines and lets older ones go over its top. Pass the recent lines only (a few more than `maxLines`), not the meeting's whole history.
- maxLines: number = 2. How many lines tall the band is, a whole number from 1 to 6. The band is always that tall, empty or full, so nothing around it moves as captions come and go. In a narrow layout a long line wraps and takes more of the band, so give it a line more there.
- placeholder: ReactNode = "Waiting for someone to speak…". The quiet line the band shows before anyone has spoken, so the person can see captions are on. Muted, and never read aloud. Translate it here.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- size: "sm" | "md" | "lg" = "md". The words' size: 14, 18 or 24px. Let the person choose.
- unavailable: ReactNode. Why captions are missing, when the meeting doesn't offer them: "Captions aren't available in this meeting". The band shows it in place of the lines, at the same height, and shows and reads no lines while it is set.

```ts
interface LiveCaptionLine {
  /** Stays the same while the line firms up, so the app replaces an interim line by its id. */
  id: string;
  /** Who said it, in full: "Mara Lind". The band shows the first word; an announcement reads it whole. */
  speaker: string;
  /** What they said so far. */
  text: string;
  /** `true` once the words will not change. Words that are not final show muted and are never announced. */
  final: boolean;
}
```
