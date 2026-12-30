# Table

Generated from the source beside it and installed with it, so the two match.

A data table: a caption, column headers, and rows, from `columns` and `rows` or from parts. It scrolls sideways inside its own region on a phone, so the page never does. With `rowHref` each row is one link with one tab stop, named by its row header, and the buttons, links and inputs in its cells keep their own taps. A `sortable` column sorts the rows when its header is pressed, and reverses them on the next press. `striped`, `dense` and `stickyHeader` (inside a height you set) change how it reads. It does not page or filter.

```tsx
import { Table } from "@/components/ouro/table/table";

<Table
  caption="Recipes"
  columns={[
    { key: "name", header: "Recipe" },
    { key: "time", header: "Time" },
    { key: "serves", header: "Serves", align: "end" },
  ]}
  rows={recipes}
  rowHref={(recipe) => `/recipes/${recipe.id}`}
/>
<Table
  caption="Orders"
  columns={[
    { key: "customer", header: "Customer", sortable: true },
    { key: "placed", header: "Placed", cell: (order) => formatDate(order.placed), sortValue: (order) => order.placed },
    { key: "total", header: "Total", align: "end", sortable: true },
  ]}
  rows={orders}
  defaultSort={{ key: "placed", direction: "descending" }}
/>
<Table caption="Pantry" hideCaption>
  <TableHeader>
    <TableRow><TableHead>Item</TableHead><TableHead align="end">Qty</TableHead></TableRow>
  </TableHeader>
  <TableBody>
    <TableRow><TableCell rowHeader>Flour</TableCell><TableCell align="end">2 kg</TableCell></TableRow>
  </TableBody>
</Table>
```

- Use `DescriptionList` instead for one thing's details as label and value pairs, and `ItemGroup` for a list of rows that need no columns, which reads better on a phone.

To sort on a server or by more than one column, control `sort` and pass the rows in that order.

Props (* is required):
- caption*: string. What the table shows: "Recipes", "Order history". It names the table and its scrolling region for screen readers, and shows above it unless `hideCaption`.
- className: string. Layout: margins, width, and the height the table scrolls inside (`max-h-96`). Appearance classes warn in development; put the Table inside a `Card` for a frame.
- dense: boolean. Tighter cells, for many rows. A row is still 44px tall on a touch screen when it is a link.
- hideCaption: boolean. Hides the caption visually and keeps it as the table's name, when a heading already shows it.
- ref: Ref<HTMLTableElement>. A ref to the `<table>` element.
- sortedLabel: ((header: string, direction: TableSortDirection) => string) = (header, direction) => `Sorted by ${header}, ${direction}`. What screen readers hear after a header sorts the rows, from the column's header and the new direction. Pass it to translate the message.
- stickyHeader: boolean. Keeps the header row at the top while the rows scroll under it. The table scrolls inside its own height, so give it one: `className="max-h-96"`. It keeps working while the table also scrolls sideways.
- striped: boolean. Shades every other body row, for long rows that are hard to follow across.
- style: CSSProperties

And the props of exactly one of these; mixing them is a type error.

With children:
- children*: ReactNode. The parts: `TableHeader`, `TableBody` and `TableFooter`, with `TableRow`, `TableHead` and `TableCell` in them.

With columns, rows, sort, defaultSort, onSortChange, rowKey, rowHref, rowExternal, externalLabel, empty:
- columns*: readonly TableColumn<NoInfer<Row>>[]. The columns, in order: each one's `header`, `key` and optional `cell`.
- defaultSort: TableSort. The column the rows are sorted by at first. Table then sorts the rows itself as the headers are pressed.
- empty: ReactNode = "Nothing here yet.". What the body shows when there are no rows, in one cell across every column.
- externalLabel: string = "(opens in a new tab)". What screen readers hear after a row link's name with `rowExternal`.
- onSortChange: ((sort: { key: string; direction: TableSortDirection }) => void). Called with the new sort when a header is pressed, with `sort` or without it.
- rowExternal: boolean. Opens every row link in a new tab, safely, and tells screen readers so with `externalLabel`.
- rowHref: TableKeysOf<Row, string | undefined> | ((row: Row) => string | undefined). Makes each row one link, with one tab stop, named by its row header cell: a function that returns the row's path (or `undefined` for a row that is not a link), or the name of a field that holds it (`rowHref="href"`), which a Server Component can pass.
- rowKey: TableKeysOf<Row, string | number> | ((row: Row, index: number) => Key). Each row's React key: the name of a field (`rowKey="slug"`) or a function. Without it, a row's `id` field, or else its position.
- rows*: readonly Row[]. The rows, in the order to show them until a `sortable` column sorts them. Table does not page them.
- sort: TableSort | null. The sorted column, controlled: Table marks its header and shows the rows in the order you pass them, so you sort them (on a server, say), and `onSortChange` tells you which sort to show next. Pass `null` while nothing is sorted.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.

```ts
type TableAlign = "start" | "center" | "end";
type TableColumn<Row> = TableColumnBase & {
  /** What the column sorts by, when its cells show something else (a `cell` renderer, a formatted date): `sortValue: (row) => row.added`. It makes the column `sortable`. */
  sortValue?: ((row: Row) => TableSortValue) | undefined;
} & (
    | {
        /** The field of each row to show, and the column's React key. */
        key: TableKeysOf<Row, ReactNode>;
        /** Renders the row's cell instead of the field's value. */
        cell?: ((row: Row, index: number) => ReactNode) | undefined;
      }
    | {
        /** The column's name for React; with `cell`, it need not be a field of the row. */
        key: string;
        /** Renders the row's cell: a badge, a formatted date, a button. From a Server Component, put the element in the row's field instead, because a function can't cross to the client. */
        cell: (row: Row, index: number) => ReactNode;
      }
  );
interface TableColumnBase {
  /** The column's name, in its header cell. Keep it even for a column of buttons, and hide it with `hideHeader`: screen readers read it with every cell. */
  header: string;
  /** Hides the header visually and keeps it for screen readers, for a column of actions. */
  hideHeader?: boolean | undefined;
  /** How the column lines up: `end` for numbers and amounts, `center` for a status mark. @default "start" */
  align?: TableAlign | undefined;
  /** Makes this column the rows' headers (`<th scope="row">`), what each row is. With `rowHref` its cell holds the row's link and names it. Without one, the first column with no `cell` renderer is, or else the first column. */
  rowHeader?: boolean | undefined;
  /** Lets long text wrap onto more lines, at least 192px wide, instead of widening the table. */
  wrap?: boolean | undefined;
  /** Layout only, on the header cell: a width (`w-32`). */
  className?: string | undefined;
  /** Makes the column's header a button that sorts the rows by it; pressing it again reverses them. */
  sortable?: boolean | undefined;
}
type TableKeysOf<Row, Value> = { [K in keyof Row]-?: Row[K] extends Value ? K : never }[keyof Row] & string;
interface TableSort {
  /** The sorted column's `key`. */
  key: string;
  /** `"ascending"`: A to Z, low to high, old to new. `"descending"`: the other way. */
  direction: TableSortDirection;
}
type TableSortDirection = "ascending" | "descending";
type TableSortValue = string | number | Date | boolean | null | undefined;
```

For a layout these props can't express, see the parts in `table-parts.tsx`.
