# FamilyBar

Generated from the source beside it and installed with it, so the two match.

The slim strip above a site's own header that links every site of a family, the same links in the same order on each, after a small heading that says what it is ("Ouro family"). The site being shown is marked `aria-current="true"`, semibold in the text colour. The strip has no surface and no line of its own: put it on the surface of the site's bar below it, and let that bar draw the one line under both. A labelled `<nav>` of plain links: the server HTML is the whole strip, so a page that never hydrates shows it as is.

```tsx
import { FamilyBar } from "@/components/ouro/family-bar/family-bar";

<FamilyBar
  heading="Lantern family"
  links={[
    { id: "home", label: "Lantern", href: "https://example.com/" },
    { id: "docs", label: "Docs", href: "https://docs.example.com/" },
    { id: "blog", label: "Blog", href: "https://blog.example.com/" },
  ]}
  current="docs"
/>
```

- Use `Navbar` instead for a site's own pages, under the FamilyBar, and `FamilyFooter` for the same links at the foot of the page.

Props (* is required):
- brand: ReactNode. The family's mark or name, before the links. It stays in place while the links scroll.
- className: string. Layout only: position (`sticky top-0`), grid placement. Appearance classes warn in development.
- current: string. The `id` of the site being shown. Its link gets `aria-current="true"` and is semibold in the text colour, so the mark is not colour alone.
- heading: string | null = "Ouro family". The small heading before the links, which says what the strip is. Screen readers hear it as the navigation's name, `label`, and not again as text. `null` leaves it out.
- label: string = heading, or "Sites" when heading is null. Names the navigation for screen readers. It is not shown.
- links*: readonly FamilyLink[]. The family's sites, in order. Give every site the same list in the same order, so the bar reads the same on each.
- ref: Ref<HTMLElement>. Reaches the rendered element.

```ts
interface FamilyLink {
  /** Names the site for `current`: "docs". It is not shown. */
  id: string;
  /** The site's name, the link's text: "Docs". */
  label: string;
  /** Where the link goes: the site's home page, "https://docs.example.com/". */
  href: string;
}
```
