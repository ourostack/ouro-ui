# FamilyFooter

Generated from the source beside it and installed with it, so the two match.

The foot of a family's site: the `FamilyBar`'s links, in the same order, in a quiet row that wraps, with the site being shown marked the same way, and the site's own extras (`children`) after them. The family's links are a labelled `<nav>` of plain links, whole in the server HTML.

```tsx
import { FamilyFooter } from "@/components/ouro/family-bar/family-footer";

<FamilyFooter links={sites} current="docs">
  <Link href="/privacy" tone="secondary">Privacy</Link>
  <Link href="/terms" tone="secondary">Terms</Link>
</FamilyFooter>
```

- Use `FamilyBar` instead for the strip above the site's header, and `Navbar` for a site's own pages.

Props (* is required):
- children: ReactNode. The site's own extras, after the family's links: its Privacy and Terms links, a line about who makes it. They fill the rest of the row, or a row of their own, and sit at its end (at its start on a phone) until you spread them: `me-auto` on the first.
- className: string. Layout only: margins, grid placement (`mt-auto`). Appearance classes warn in development.
- current: string. The `id` of the site being shown, marked `aria-current="true"`, in the text colour with a primary underline.
- label: string = "All sites". Names the footer's navigation for screen readers, apart from the bar's. It is not shown.
- links*: readonly FamilyLink[]. The family's sites, in order: the list the site's `FamilyBar` takes.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.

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
