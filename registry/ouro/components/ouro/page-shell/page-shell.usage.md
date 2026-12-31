# PageShell

Generated from the source beside it and installed with it, so the two match.

The page column of a site: centred content with a side gutter that grows with the screen and clears a phone's notch, and a wider column on big screens; a theme sets `--ouro-page-column` and `--ouro-page-gutter` to change them. Sizes are in `rem`, so the larger root text size that `ouro-base` sets on big screens widens the column with it, and a huge display is not a thin strip of text in a sea of margin.

```tsx
import { PageShell } from "@/components/ouro/page-shell/page-shell";

<PageShell>
  <PageSection>
    <h2>Work</h2>
  </PageSection>
</PageShell>
```

- Use `PageSection` inside it for the vertical rhythm between a page's sections, and `Stack` instead for spacing inside a column.

For plain markup, `class="ouro-page"` from `ouro-plain` is the same column.

Props (* is required):
- className: string. Layout only: margins, grid placement. Appearance classes warn in development.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.

# PageSection

One section of a page: generous space above and below, and a hairline on top that separates it from the one before. Put sections inside a `PageShell`.

```tsx
import { PageSection } from "@/components/ouro/page-shell/page-shell";

<PageSection aria-labelledby="work">
  <h2 id="work">Work</h2>
</PageSection>
```

- Use `Card` instead for a boxed block of content, and `Separator` for a rule on its own.

Props (* is required):
- className: string. Layout only: margins, grid placement. Appearance classes warn in development.
- ref: Ref<HTMLElement>. Reaches the rendered element.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.
