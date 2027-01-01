# Static CSS

Ouro HX's tokens also come as plain stylesheets, for a page with no build step and no Tailwind: a status page, a report or a prototype written in HTML.[^files] They hold the tokens only. Components still install with shadcn.

## Use them

Link `ouro-base.css` first, then one theme:

```html
<link rel="stylesheet" href="css/ouro-base.css" />
<link rel="stylesheet" href="css/themes/chart.css" />
```

Then use the tokens in your own CSS:

```css
body {
  background: var(--background);
  color: var(--foreground);
  font-family: var(--font-sans);
}

h1,
h2 {
  font-family: var(--font-heading);
}

.panel {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius-ouro-lg);
  box-shadow: var(--shadow-sm);
}

.status-done {
  color: var(--success);
}

.status-waiting {
  color: var(--warning);
}

@media (prefers-reduced-motion: no-preference) {
  .loading {
    animation: ouro-pulse 2s var(--ouro-ease-in-out) infinite;
  }
}
```

### A site with its own look

Start a new site with [the plain HTML start](installing.md#plain-html), which has all of this in place. To move a site onto it, link `ouro-base.css`, `ouro-theme.css` and `ouro-plain.css`, then use these classes from `ouro-plain.css`, and write no layout of your own:[^site]

- `ouro-site` on `<body>`: the theme's colours and fonts, the sizes and spacing of headings, text and links, and a footer that stays at the bottom of a short page.
- `ouro-page` on the header, the main content and the footer: the column and its side margins. A page that sets `padding: 3rem 0` on the same element still keeps its margins.[^page]
- `ouro-site-head` and `ouro-site-foot`: the header, with the site's name and its links, and the footer.
- `ouro-lede`: the sentence under the title. `ouro-sr-only`: words only a screen reader reads, such as the label of a field that has a placeholder. `ouro-button`: a link or button that is the page's main action.
- `ouro-button-secondary`: beside `ouro-button`, for a quieter action. `ouro-button-row`: buttons in a row, which wraps. `ouro-field`: a text field, large enough that a phone does not zoom in on it.
- `ouro-full-view`: on `main`, a view as tall as the window. Its title sits in `ouro-full-view-head`. For a phone's keyboard, set `--ouro-seen-height` on the root to `visualViewport.height` as it changes.
- `ouro-messages`: the conversation in that view, which scrolls. It holds `ouro-messages-log`, for the messages, then `ouro-composer`. An `ouro-message` is one message; `data-from="me"` puts yours at the end. `ouro-message-note` is a line from nobody, such as a date. `ouro-composer` holds the field and its button; the messages pass under it and end above it.
- `ouro-grouped`: beside `ouro-site` on `<body>`, for a phone app's page: cards on a quieter ground. `ouro-list` is a card of rows. An `ouro-list-row` can start with a picture; next comes `ouro-list-words` (a name and one line under it) or a `<dt>`, and last a `<dd>` or a chevron. A row that opens something is a button or a link with `ouro-row` and `ouro-focus-ring-inset` too. `ouro-list-note` is the small print under a list. A view that stands on `--background` instead, such as a conversation, sets `--ouro-ground: var(--background)`, which its title's bar takes.
- `ouro-back`: Back, first in `ouro-full-view-head`; the title then sits in the middle. `ouro-slide` on `<html>`: views slide in and out. Set `data-ouro-way` there to `in` or `out`, then change the view in `document.startViewTransition`.

Give the site its brand by setting the theme's tokens in one `:root` rule after these files, after `ouro-theme.css`:

```css
:root {
  --background: #fcf5eb;
  --foreground: #2c1a0d;
  --primary: #71421d;
  --border: #e6d8c5;
  --font-heading: "Figtree", system-ui, sans-serif;
  --ouro-heading-weight: 800;
}
```

## The files

They live in [`site/public/css/`](../../site/public/css/):

| File                  | What it holds                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `ouro-base.css`       | The radius scale, the success and warning colors, motion durations and easings, the overlay layer and the `ouro-*` keyframes.[^base]        |
| `ouro-theme.css`      | Ouro HX's default theme: shadcn/ui's color tokens in light and dark.[^tokens]                                                               |
| `ouro-plain.css`       | Ouro HX's states as classes for markup that is not an Ouro component: the page's column and margins, the focus ring, rows, disclosures, a skip link, a plain site's page, links, toggles, segmented choices and options. Load it after `ouro-base.css` only if the page has such markup.[^plain] |
| `ouro-fragment-focus.js` | [fragmentFocusScript](../fragmentFocusScript.md) as a file, for a page whose security policy refuses inline scripts. Load it first in `<body>`, with no `defer`.[^focus-file] |
| `ouro-input-modality.js` | [inputModalityScript](../inputModalityScript.md) as a file, for a page whose security policy refuses inline scripts. Load it first in `<head>`, with no `defer`.[^input-modality-file] |
| `themes/<preset>.css` | One of the site's theme presets, with its fonts: `pearl`, `abyss`, `brass`, `chart`, `coral` or `cookbook`.[^fonts] |

`ouro-base.css` leaves out the `press` and `rounded-full` utilities, which need Tailwind; its header names what it leaves out.[^base] A preset's fonts load from `../../fonts/`, so keep `css/` and `fonts/` side by side when you copy them.[^fonts]

## Dark mode

Put `class="dark"` or `class="light"` on `<html>` to choose a mode. Without either class, the page follows the system's setting (`prefers-color-scheme`).[^dark] The system rule has the specificity of `:root`, so a `:root` rule of yours that comes after these files still wins.[^dark]

## Where to get them

- Copy `site/public/css/` and `site/public/fonts/` from a commit into your site, keeping the two folders side by side.
- Or link the copies the site serves from its `css/` folder, which change when the site does.
- Or pin a commit through a CDN that mirrors GitHub, such as jsDelivr: `https://cdn.jsdelivr.net/gh/ourostack/ouro-ui@<commit>/site/public/css/ouro-base.css`.

Keep the MIT notice at the top of each file. The fonts carry the SIL Open Font License, in `site/public/fonts/LICENSE.txt`.[^licence]

## Changing them

Don't edit the files. Edit `registry/ouro/theme/ouro-base.css`, `registry/ouro/theme/ouro-plain.css`, `registry/ouro/theme/ouro-theme.css` or `site/src/themes/<preset>.css`, then run `pnpm site:static-css`. `site:build` runs it with `--check` and fails when a file is stale.[^stale]

[^files]: test:site/scripts/static-css.test.mjs::the files are plain CSS: no Tailwind at-rules, imports or nested rules verify:testExists(site/scripts/static-css.test.mjs::the files are plain CSS: no Tailwind at-rules, imports or nested rules)

[^base]: test:site/scripts/static-css.test.mjs::ouro-base keeps every value of ouro-base.css, turns @theme inline into :root and leaves out its Tailwind utilities verify:testExists(site/scripts/static-css.test.mjs::ouro-base keeps every value of ouro-base.css, turns @theme inline into :root and leaves out its Tailwind utilities)

[^tokens]: test:site/scripts/static-css.test.mjs::every token of each theme reaches its file, in light and dark verify:testExists(site/scripts/static-css.test.mjs::every token of each theme reaches its file, in light and dark)

[^fonts]: test:site/scripts/static-css.test.mjs::a preset's fonts load from site/public/fonts, by a path that holds on Pages and in the repository verify:testExists(site/scripts/static-css.test.mjs::a preset's fonts load from site/public/fonts, by a path that holds on Pages and in the repository)

[^dark]: test:site/scripts/static-css.test.mjs::each .dark block is mirrored for the system's dark mode, at :root's specificity, unless the page chose .light or .dark verify:testExists(site/scripts/static-css.test.mjs::each .dark block is mirrored for the system's dark mode, at :root's specificity, unless the page chose .light or .dark)

[^licence]: test:site/scripts/static-css.test.mjs::each file names its source, says not to edit it, and carries the MIT notice; site/public/fonts/LICENSE.txt verify:testExists(site/scripts/static-css.test.mjs::each file names its source, says not to edit it, and carries the MIT notice) verify:fileLine(site/public/fonts/LICENSE.txt, /SIL OPEN FONT LICENSE/)

[^stale]: test:site/scripts/static-css.test.mjs::the committed files under site/public/css are what the script writes; package.json verify:testExists(site/scripts/static-css.test.mjs::the committed files under site/public/css are what the script writes) verify:fileLine(package.json, /static-css\.mts --check/)
[^plain]: test:site/scripts/static-css.test.mjs::ouro-plain keeps every class of ouro-plain.css and its tokens, as plain CSS verify:testExists(site/scripts/static-css.test.mjs::ouro-plain keeps every class of ouro-plain.css and its tokens, as plain CSS)
[^page]: test:registry/ouro/theme/theme.test.tsx::the page column class for plain markup > keeps its gutter when the page's own padding shorthand would take it away, and takes its width and gutter from the theme; test:registry/ouro/theme/theme.test.tsx::the page column class for plain markup > matches PageShell's column and gutter at %ipx verify:testExists(registry/ouro/theme/theme.test.tsx::the page column class for plain markup > keeps its gutter when the page's own padding shorthand would take it away, and takes its width and gutter from the theme) verify:testExists(registry/ouro/theme/theme.test.tsx::the page column class for plain markup > matches PageShell's column and gutter at %ipx)
[^site]: test:registry/ouro/theme/theme.test.tsx::the classes for a site of plain pages > draw a main action as Button draws one verify:testExists(registry/ouro/theme/theme.test.tsx::the classes for a site of plain pages > draw a main action as Button draws one) verify:testExists(registry/ouro/theme/theme.test.tsx::the classes for a site of plain pages > keep the footer at the bottom of a short page)
[^focus-file]: test:site/scripts/static-css.test.mjs::ouro-fragment-focus.js is the script fragmentFocusScript writes verify:testExists(site/scripts/static-css.test.mjs::ouro-fragment-focus.js is the script fragmentFocusScript writes)
[^input-modality-file]: test:site/scripts/static-css.test.mjs::ouro-input-modality.js is the parser-run inputModalityScript verify:testExists(site/scripts/static-css.test.mjs::ouro-input-modality.js is the parser-run inputModalityScript)
