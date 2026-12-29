# Hero

Generated from the source beside it and installed with it, so the two match.

The top of a page: a headline with an optional line above it (`eyebrow`) and a status beside that (`badge`), a trail above them (`breadcrumb`), a lede under the headline (`description`), the page's buttons (`actions`), more such as a byline (`children`), and a big picture, or something live in its place (`media`), below. The picture is light and dark art, swapped with the page's dark mode. The picture rises into place when it first appears unless `motion="none"`, and it is never shown wider than its intrinsic width. Its frame takes the theme's xl corners, in Ouro's corner shape.

```tsx
import { Hero } from "@/components/ouro/hero/hero";

<Hero
  eyebrow="Recipes"
  title="Dinner, sorted"
  description="Plan the week, shop once, cook without the scramble."
  actions={<Button>Start planning</Button>}
  picture={{
    light: { src: "/hero.jpg", width: 1536, height: 576, alt: "A table set for four" },
    dark: { src: "/hero-night.jpg", width: 1536, height: 576 },
  }}
/>
```

- Use `PageHeader` instead for a page's top with no picture, and `Heading` for a plain title with nothing around it.

Props (* is required):
- actions: ReactNode. The hero's buttons or links, such as Ouro buttons. They sit right under the lede, its next element, on the lede's edge, set a little further from it than the lines of text are from each other. Pass the page's main button here, not in `description`.
- badge: ReactNode. A short status beside the eyebrow, such as a `Badge`: `badge={<Badge>Beta</Badge>}`. Hero sets it on the eyebrow's line, or on that line alone without an eyebrow, and leaves its look to what you pass.
- breadcrumb: ReactNode. A trail above everything else, such as a `Breadcrumb`, on the text's edge.
- children: ReactNode. More under the actions, in the text column, such as a byline, a note or a short recording. In the split layout it sits beside the picture. A second picture or a demo belongs in the next section, not the hero.
- description: ReactNode. The lede: a short paragraph under the title. Text is set in a `<p>`; anything else, such as paragraphs or a list, is set in a `<div>` so it can hold blocks, and Hero clears its first block's top margin and its last block's bottom margin, so a paragraph needs no `m-0`. It runs the full width of the hero's text column, like the title. Its lines are balanced to even lengths in every layout, so the last line is never left short; a lede longer than the browser balances, a few lines, wraps as usual. To choose where a lede breaks, set each phrase in its own `inline-block` span, as the `LongLede` story does.
- eyebrow: ReactNode. A short line above the title that says what kind of page this is.
- fullWidth: boolean. Stretches the hero to the width of its container, with no gutter or cap of its own, for a hero inside a page column that already sets the width. Without it the hero keeps a gutter at either side and caps its width.
- headingLevel: 1 | 2 = 1. The title's heading level: `1` for the page's headline, `2` when the hero heads a section.
- layout: "stage" | "column" | "split" = "stage". `stage` centres the text over the picture; `column` aligns both to a reading column; `split` puts the copy and the media side by side from 64rem, and stacks them like `column` below that, for a page whose picture or live media belongs next to its words.
- media: ReactNode. Something live in the picture's place, such as a video, a demo or a scene. It rises in like a picture and fills the hero's width, up to `mediaWidth`. Use `picture` for a still image.
- mediaWidth: number. The widest the live `media` is shown, in pixels, such as a scene image's intrinsic width, so it is never upscaled. Without it the media fills the hero's width. A `picture` uses its own `width` instead.
- motion: "rise" | "none" = "rise". `rise` lifts the picture into place when it first appears, with reduced motion fading it in. The rise is a CSS transition from `@starting-style` in Hero's own classes, so it plays from server-rendered HTML before any JavaScript runs, and it needs no keyframes and no stylesheet to import. It takes its duration and easing from `ouro-base`'s `--ouro-duration-slow`, `--ouro-duration-fast` and `--ouro-ease-out`. The wrapper carries `data-starting-style` only while a hydrated page sees the rise running, so server HTML that never hydrates, such as an Astro page without client JavaScript, carries no marker.
- picture: HeroPictures. The big picture, shown under the text: `{ light, dark }`, the same scene by day and at night, swapped with the page's dark mode. Both are required: a hero has night art. Once the picture shown has loaded, the media frame carries `data-loaded`, so a site or a test can wait on `[data-slot="hero-media"][data-loaded]`. A small inline script in the server's HTML sets it before any JavaScript bundle runs, and Hero sets it itself after hydration or a client render, so it also arrives where a content security policy blocks inline scripts.
- ref: Ref<HTMLElement>. Reaches the rendered element.
- title*: ReactNode. The hero's headline, its `<h1>` (or `<h2>` with `headingLevel={2}`). Required.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.

```ts
interface HeroPicture {
  /** The fallback `<img>` file. */
  src: string;
  /** The intrinsic pixel width of the wide file. The picture is never shown wider than this. */
  width: number;
  /** The intrinsic pixel height, which sets the picture's aspect ratio and stops layout shift. */
  height: number;
  /** What the picture shows. Required unless `decorative` is set. */
  alt?: string;
  /** Hides the picture from assistive technology, with `alt=""`. */
  decorative?: boolean;
  /** `<source>` elements, in order: for example phone formats with a `media` query, then wide formats. */
  sources?: HeroPictureSource[];
  /** The `<img>`'s `srcset`. */
  srcSet?: string;
  /** The `<img>`'s `sizes`. */
  sizes?: string;
  /** Loads the picture early with `fetchPriority="high"`. Otherwise it loads lazily. In `{ light, dark }`, see `HeroPictures` for how each twin loads. */
  priority?: boolean;
  /** A wide aspect ratio, such as `"8 / 3"`, applied on wider screens in the stage and column layouts. */
  crop?: string;
  /** The focal point kept in view when the picture is cropped, as an `object-position`, such as `"50% 80%"` for a subject near the bottom. Set it on each picture: the dark one takes the light one's unless it has its own. @default "50% 42%" */
  focus?: string;
  /** A colour painted in the picture's box while the image loads, such as the art's main colour, in place of an empty hole. */
  placeholder?: string;
}
interface HeroPictures {
  /** The art shown in light mode, and the frame both are shown in. */
  light: HeroPicture;
  /** The same scene at night, shown in dark mode. */
  dark: HeroPicture;
}
interface HeroPictureSource {
  /** The source's `srcset`, such as an AVIF or WebP file. */
  srcSet: string;
  /** The MIME type, such as `image/avif`. */
  type?: string;
  /** A media query that picks this source, such as `(max-width: 40rem)`. */
  media?: string;
  /** The `sizes` for this source. */
  sizes?: string;
  /** This source's intrinsic pixel width, when its art has another shape than the picture's own, such as a phone crop. With `height`, it holds the image's box to this source's shape before the file arrives, so the page doesn't shift. */
  width?: number;
  /** This source's intrinsic pixel height, with `width`. */
  height?: number;
}
```
