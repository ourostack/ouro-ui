# heroPreloadScript

Generated from the source beside it and installed with it, so the two match.

The inline script that preloads the hero's twin for the page's scheme, from the `<head>`, so the browser fetches that twin once. It reads the `dark` class `colorSchemeScript` sets, picks that twin, and adds one `<link rel="preload">` for exactly the source its `<picture>` will use: the first `sources` entry whose `media` matches, or else the twin's own `srcSet` and `sizes`. Use one twin's `priority` instead when most visitors see the same scheme, with no helper.

```tsx
import { heroPreloadScript } from "@/lib/ouro/hero-preload-script";

<html lang="en" suppressHydrationWarning>
  <head>
    <script dangerouslySetInnerHTML={{ __html: colorSchemeScript() + heroPreloadScript({ light, dark }) }} />
  </head>
  <body>{children}</body>
</html>
```

Parameters (* is required):
- pictures*: HeroPreloadPictures

Returns `string`.

```ts
interface HeroPreloadPicture {
  /** The fallback file. The preload's `href`, or the first file of `srcSet` when it is absent. */
  src?: string | undefined;
  /** The `<img>`'s `srcset`. */
  srcSet?: string | undefined;
  /** The `<img>`'s `sizes`. */
  sizes?: string | undefined;
  /** The `<source>` elements, in order. */
  sources?: HeroPreloadSource[] | undefined;
}
interface HeroPreloadPictures {
  /** The art shown in light mode. */
  light: HeroPreloadPicture;
  /** The art shown in dark mode. */
  dark: HeroPreloadPicture;
}
interface HeroPreloadSource {
  /** The source's `srcset`. */
  srcSet: string;
  /** The source's `sizes`. */
  sizes?: string | undefined;
  /** The MIME type, such as `image/avif`. */
  type?: string | undefined;
  /** The media query that picks this source. */
  media?: string | undefined;
}
```
