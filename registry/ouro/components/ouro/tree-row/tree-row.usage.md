# TreeRow

Generated from the source beside it and installed with it, so the two match.

One row of a tree, as in a sidebar of teams and their channels or of folders and their subfolders: a chevron gutter, an indent per level, a soft fill while selected, and a count or mark at the end. Rows inside `children` open and close with the same motion as Collapsible.

```tsx
import { TreeRow } from "@/components/ouro/tree-row/tree-row";

<TreeRow label="Builds" expanded onToggle={setOpen} toggleLabel="Collapse Builds" trailing="3">
  <TreeRow label="Nightly" selected onSelect={choose} />
</TreeRow>
```

- Use `Collapsible` instead for one section of content under a title.
- Use `NavigationRail` instead for a few top-level places that never nest.

Props (* is required):
- children: ReactNode. The rows inside it, shown while it is open.
- className: string. Layout only: margins, width, grid placement (`mt-4`). Appearance classes warn in development.
- depth: number. How many levels in, for a flat list of rows; each is 24px. Rows inside `children` are indented by their parent instead.
- expanded: boolean. Whether it is open. Leave it out for a leaf, which keeps the chevron's gutter empty so its name lines up with its siblings'.
- face: ReactNode. What draws before the name: an icon, or your own face (a team's picture).
- label*: ReactNode. The row's name: text, or your own element when the name needs a hook or a mark. Give `toggleLabel` when it is not text.
- onSelect: (() => void). Called when the person chooses the row. Without it, a row with `expanded` opens and closes from the whole row.
- onToggle: ((expanded: boolean) => void). Called with the new state when the person opens or closes it: from the chevron, and from the whole row unless `onSelect` is set.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- selected: boolean. Whether it is the chosen row.
- toggleLabel: string. Names the chevron's button (`Collapse Builds`).
- trailing: ReactNode. At the end of the row, such as a count.
