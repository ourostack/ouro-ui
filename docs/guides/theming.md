# Theming

Ouro HX parts paint themselves from a small set of CSS variables, the ones a shadcn/ui theme sets. Change them and your app changes coats: buttons, menus, dialogs, charts and focus rings, without touching a component.

You can try it on the [home page](/): pick one of the coloured dots near the top, or open "Theme" in the header.

## Start from a preset

On the home page, choose a preset under "Repaint the whole ship", then press "Copy theme". Paste what you copied at the end of your global CSS. It brings `:root`, `.dark`, `@theme inline` and the preset's fonts. "Copy tokens only" brings just the variables, if you already load your own fonts.

The default look, Pearl, is what `ouro-theme` installs:

```sh
npx shadcn@latest add ourostack/ouro-ui/ouro-theme#v1.3.1286
```

## Mix your own paint

A theme's personality lives in a handful of lines. Put these after your theme's CSS and change the values:

```css
:root {
  --primary: #1a7f37;
  --primary-foreground: #ffffff;
  --ring: #1a7f37;
  --radius: 0.5rem;
}
.dark {
  --primary: #3fb950;
  --primary-foreground: #04170a;
  --ring: #3fb950;
}
```

- `--primary` is your brand colour: the main button, links, the checked box, the chosen tab.
- `--primary-foreground` is the text that sits on it. Keep it readable: at least 4.5 to 1 against `--primary`.
- `--ring` is the focus ring that keyboard users follow.
- `--radius` sets the corners. `0rem` is square; `1rem` is pebble-round.

The maker on the home page, under "Or mix your own paint", writes these lines for you while the sample repaints.

## Go further

The other variables cover the rest of the room: `--background` and `--foreground` for the page, `--card` and `--popover` for raised surfaces, `--muted` and `--muted-foreground` for quiet text, `--border` and `--input` for lines, `--destructive` for danger, `--chart-1` to `--chart-5` for data. Ouro HX also reads `--font-heading` for headings and the `--shadow-xs` to `--shadow-xl` scale for depth.

Headings are set a little tighter at each larger size, which suits a sans-serif.[^tighter] A serif heading font has less room between its letters, so with one in `--font-heading`, set `--ouro-heading-tracking` in `:root` to the share of that tightening to keep: `0.5` for half, `0` for the font's own spacing. It defaults to `1`.[^tracking]

### Nest corners and pictures

Use `rounded-ouro-inner` for a frame inside another: it subtracts the inset from the outer radius, stopping at zero.[^nested-corners] Set `--ouro-fr` to the outer frame's radius and `--ouro-fi` to its padding plus border.

Choose an outer radius comfortably larger than the inset to keep the inner corner visibly rounded; when the inset reaches the radius, the inner corner is square.[^nested-corners]

```html
<div class="frame"><div class="rounded-ouro-inner">Inside</div></div>
```

```css
.frame {
  --ouro-fr: calc(var(--radius) * var(--ouro-radius-scale, 1));
  --ouro-fi: calc(var(--spacing) * 2);
  --corner-shape: var(--ouro-corner-shape);
  border-radius: var(--ouro-fr);
  corner-shape: var(--corner-shape);
  padding: var(--ouro-fi);
}
```

This is the formula for `rounded-ouro-lg`; write the outer step's formula on the frame so a radius set by a nested theme takes effect there too.[^nested-scoped] When the outer frame overrides its shape, set `--corner-shape` there as well, so the inner corner follows it.[^nested-shape]

For a capsule, use `rounded-ouro-control` on the outer frame and take its capped radius from `--ouro-control-r`.[^nested-corners]

```html
<div role="group" aria-label="Actions" class="capsule rounded-ouro-control">
  <button class="rounded-ouro-inner">Inside</button>
</div>
```

```css
.capsule {
  box-sizing: border-box;
  height: var(--ouro-size-11);
  padding: var(--ouro-size-1_5);
  --ouro-control-h: var(--ouro-size-11);
  --ouro-control-radius: var(--ouro-size-11);
  --ouro-fr: var(--ouro-control-r);
  --ouro-fi: var(--ouro-size-1_5);
}
.capsule > button { height: 100%; }
```

Set `--ouro-fr` and `--ouro-fi` again for a frame nested further inside. For a square picture, use `rounded-ouro-picture`: its `--ouro-picture-radius` follows the picture's own size and matches a person's Avatar by default.[^picture-corners] In your own CSS the same corner is:

```css
.picture {
  --corner-shape: var(--ouro-corner-shape);
  border-radius: var(--ouro-picture-radius);
  corner-shape: var(--corner-shape);
}
```

Add [`squircleCorners()` to the build](installing.md) for engines without native `corner-shape`, including when the corners are in your own CSS.

### Floating surfaces

Use `ouro-floating-surface` on a band over content. It paints translucent glass from the local `--card`, uses `--card-foreground` for text and lifts on `--shadow-sm`; the band computes `--ouro-floating-surface` where it is drawn, so a nested theme takes effect too.[^floating-surface][^floating-scoped] It turns solid without blur under reduced transparency, and adds a visible edge under more contrast or forced colours.[^floating-preferences]

```html
<div class="ouro-floating-surface rounded-ouro-xl">Actions</div>
```

For a separate lift, use the theme's shadow step rather than a fixed shadow:

```css
.raised { box-shadow: var(--shadow-md); }
```

Tailwind and the Pearl preset define the shadow scale; a plain-CSS theme without it needs `--shadow-sm` for the floating band and `--shadow-md` for the separate lift above.[^floating-shadow] Check text contrast against the content behind your own theme's glass.

[^nested-corners]: test:registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > nests a control and a frame by their own radii less the inset, down to zero, as squircles verify:testExists(registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > nests a control and a frame by their own radii less the inset, down to zero, as squircles)
[^nested-scoped]: test:registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > nests a frame against its scoped theme's radius verify:testExists(registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > nests a frame against its scoped theme's radius)
[^nested-shape]: test:registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > keeps a nested corner in its outer control's shape inside an Ouro subtree verify:testExists(registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > keeps a nested corner in its outer control's shape inside an Ouro subtree)
[^picture-corners]: test:registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > rounds a picture by its own size, matching a person's Avatar in either engine verify:testExists(registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > rounds a picture by its own size, matching a person's Avatar in either engine)
[^floating-surface]: test:registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > paints a floating band from the local theme with the theme's lift and readable text over light and dark content verify:testExists(registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > paints a floating band from the local theme with the theme's lift and readable text over light and dark content)
[^floating-scoped]: test:registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > uses the card and foreground overridden in a nested theme verify:testExists(registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > uses the card and foreground overridden in a nested theme)
[^floating-preferences]: test:registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > makes the floating band solid without blur under reduced transparency, overriding utility paint; test:registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > makes the floating band solid with a visible edge under more contrast and forced colours verify:testExists(registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > makes the floating band solid without blur under reduced transparency, overriding utility paint) verify:testExists(registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > makes the floating band solid with a visible edge under more contrast and forced colours)
[^floating-shadow]: registry/ouro/theme/ouro-base.css; site/src/themes/pearl.css; registry/ouro/theme/theme.test.tsx verify:fileLine(registry/ouro/theme/ouro-base.css, /box-shadow: var\(--shadow-sm, none\)/) verify:fileLine(site/src/themes/pearl.css, /--shadow-sm:/) verify:fileLine(site/src/themes/pearl.css, /--shadow-md:/) verify:testExists(registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > paints a floating band from the local theme with the theme's lift and readable text over light and dark content)

### Hover, pressed and selected

These variables set how a row looks hovered, pressed and selected. `ouro-base` defines them from shadcn's own `--foreground`, `--background` and `--accent`, so a theme without `ouro-theme` still has them. `ouro-theme` tunes them for the Ouro look.

| Variable | Sets |
| --- | --- |
| `--ouro-row-hover`, `--ouro-row-pressed` | A row's fill while hovered and pressed |
| `--ouro-row-selected`, `--ouro-row-selected-hover`, `--ouro-row-selected-pressed` | The selected row's fill at rest, hovered and pressed |
| `--ouro-option-highlighted-bg` | The fill of the highlighted option in Combobox and Command, by keyboard or pointer. Unset, it is `--accent`. Set it to `var(--ouro-row-selected)` to match a selected row. Both lists open in a portal, so set these on `:root` or on the app's theme scope, not on one field |
| `--ouro-option-highlighted-outline` | The outline of that option, as an `outline` shorthand such as `1px solid red`. Unset, the option keeps the outline it has today |
| `--ouro-row-hover-shadow` | The edge a hovered row draws under more contrast (`prefers-contrast: more`); otherwise a hovered row is its fill alone |
| `--ouro-row-radius` | A row's corner |
| `--ouro-state-hover`, `--ouro-state-pressed` | How strongly a state layer tints |

Set them in `:root` and `.dark` after the Ouro tokens.

### Dark mode

Set light values in `:root` and dark values in `.dark`. Ouro HX switches with the `dark` class on `<html>`, as shadcn/ui does.

A site that marks dark mode another way, such as `data-theme="dark"` on `<html>` with the system setting when no theme is chosen, keys its dark values to that instead, and redefines Tailwind's `dark` variant to match, so Ouro HX's `dark:` styles, Hero's night art among them, follow the same signal.[^variant]

```css
@custom-variant dark {
  &:where([data-theme="dark"], [data-theme="dark"] *) {
    @slot;
  }
  @media (prefers-color-scheme: dark) {
    &:where(:root:not([data-theme="light"]) *) {
      @slot;
    }
  }
}
```

## Live

The site's Live theme is Pearl under your own sky. It reads only your device's clock and time zone, so nothing asks for your location. At dawn the page turns rosy, by day it is Pearl's blue, at dusk it goes golden and at night it lights indigo lanterns. The porthole's sky, sun and sea follow along. Your own app can do the same by swapping a few of the variables above on a timer.

[^tracking]: registry/ouro/components/ouro/text/heading.test.tsx verify:testExists(registry/ouro/components/ouro/text/heading.test.tsx::Heading tracking > scales the tightening by the theme's --ouro-heading-tracking, so a serif heading font can keep its own spacing)

[^tighter]: registry/ouro/components/ouro/text/heading.test.tsx verify:testExists(registry/ouro/components/ouro/text/heading.test.tsx::Heading tracking > tightens as the text grows: none at body size, more at each larger size)

[^variant]: registry/ouro/components/ouro/hero/hero.tsx verify:fileLine(registry/ouro/components/ouro/hero/hero.tsx, /dark: "hidden dark:block"/)

## Scrollers have a surface of their own

`ScrollArea` and `MessageList` paint their scrolling element with `--ouro-scroller-surface` when set, or their local `--muted` otherwise, including inside a nested theme.[^scroller-surface] Card, Popover, Menu, Select, Combobox, Navigation menu, Dialog and Sheet set it to their own fill, so a scroller inside them looks the same as before. Chromium on Windows keeps a see-through scroller off the compositor where LCD text is on (ourostack/ouro-ui#2891), so an opaque scroller is what lets the list scroll without repainting.

To choose a different surface, set the token on the scroller or its parent:

```css
.panel {
  --ouro-scroller-surface: var(--card);
}
```

On glass (a blurred or see-through fill), set it to `transparent`, so the glass shows through the scroller.

If your own CSS reads the token, use `var(--ouro-scroller-surface, var(--muted))`: the token is unset unless an app or surface sets it.[^scroller-surface]

[^scroller-surface]: test:registry/ouro/components/ouro/scroll-area/scroll-area.surface.test.tsx::ScrollArea surface > paints its viewport with the muted surface, opaque, on the page (%s); test:registry/ouro/components/ouro/message/message-list.surface.test.tsx::MessageList surface > paints its scroller with the muted surface, opaque, on the page (%s) verify:testExists(registry/ouro/components/ouro/scroll-area/scroll-area.surface.test.tsx::ScrollArea surface > paints its viewport with the muted surface, opaque, on the page (%s)) verify:testExists(registry/ouro/components/ouro/scroll-area/scroll-area.surface.test.tsx::ScrollArea surface > uses the nested dark theme's muted surface without overriding an app's surface token) verify:testExists(registry/ouro/components/ouro/message/message-list.surface.test.tsx::MessageList surface > paints its scroller with the muted surface, opaque, on the page (%s))
