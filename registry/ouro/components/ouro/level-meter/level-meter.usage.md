# LevelMeter

Generated from the source beside it and installed with it, so the two match.

A small live input level: a row of bars that light from the start edge as a microphone picks up sound, so the person can tell it hears them before anyone else does (before joining a call, in a device menu, in a "test your microphone" row). The app feeds `value`, the microphone's linear amplitude from 0 to 1, as often as about 15 times a second, and the meter maps it to its bars on a decibel scale, so ordinary speech lights about half of them.

```tsx
import { LevelMeter } from "@/components/ouro/level-meter/level-meter";

<LevelMeter label="Microphone level" value={rms} />
<LevelMeter label="Microphone level" hideLabel value={rms} size="sm" bars={5} />
<LevelMeter label="Microphone level" value={rms} muted={micMuted} />
```

- Use `Progress` instead to show how far along a task is, and `Spinner` for a wait you can't measure.

The bars move as an audio meter's do: they rise within about 50 ms and fall over about 350 ms, so they hold between syllables. Every bar is the row's full height: lit bars are filled in the tone and unlit ones are a quiet track with no outline. Nothing moves or scales; a bar's colours cross-fade as it lights and goes out, the same with reduced motion. With more contrast unlit bars are outlined, and under forced colours each bar keeps an edge and a lit one is Highlight.

Props (* is required):
- bars: number = 8. How many bars to draw, a whole number from 3 to 24. A number outside that, or with a fraction, draws the nearest one.
- className: string. Layout only: margins, grid placement (`mt-2`, `ms-auto`). Appearance classes warn in development; use `tone` and `size`.
- hideLabel: boolean. Hides the label visually; screen readers still use it.
- id: string. The meter's id, for `aria-describedby` elsewhere on the page.
- label*: string. What the meter measures: "Microphone level". It names the meter for screen readers.
- muted: boolean. The microphone is muted: the lit bars dim to the muted foreground, whatever the tone, and still follow `value`, so the person can tell the microphone hears them while nobody else does. Screen readers hear "Muted" (`valueText.muted`) and a value of 0, whatever the level.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- size: "sm" | "md" | "lg" = "md". The meter's size: bars 12px, 16px or 24px high. `sm` fits a menu row.
- tone: "primary" | "secondary" | "destructive" | "success" | "warning" = "success". Color role from the theme for the lit bars, named after its token. Unlit bars are always a quiet track in the input colour, so a silent meter is quiet whatever its tone. `secondary` fills lit bars in the muted foreground, as `muted` does.
- value*: number. The microphone's linear amplitude now, from 0 (silence) to 1 (full scale): the RMS of the samples an `AnalyserNode` gives, fed up to about 15 times a second. The meter maps it to its bars on a decibel scale from -60 dBFS (no bar) to 0 dBFS (every bar), so ordinary speech, around -40 to -20 dBFS, lights 3 to 5 of 8 bars. An amplitude below 0 or not a number shows as silence, and one above 1 as full scale. To get it: `analyser.getFloatTimeDomainData(samples)`, then `Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length)`.
- valueText: LevelMeterValueText = { quiet: "Quiet", speaking: "Speaking", loud: "Loud", muted: "Muted" }. The words screen readers hear for the loudest level of the last 1.5 seconds: below -48 dBFS, up to -12 dBFS, and from there, and the word while `muted`. Translate them with the rest of your interface.

```ts
interface LevelMeterValueText {
  /** Below -48 dBFS, silence included: "Quiet". */
  quiet: string;
  /** From -48 dBFS up to -12 dBFS, where speech sits: "Speaking". */
  speaking: string;
  /** From -12 dBFS up: "Loud". */
  loud: string;
  /** While `muted`, whatever the level: "Muted". */
  muted: string;
}
```
