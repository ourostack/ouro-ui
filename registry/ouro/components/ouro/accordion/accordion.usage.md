# Accordion

Generated from the source beside it and installed with it, so the two match.

A stack of titles that each open their own content, for FAQs and long settings pages. One item opens at a time unless you pass `multiple`. Panels grow to their content height with CSS, titles sit inside headings, closed content is in the server HTML and found by the page search of browsers that support `hidden="until-found"`, and rows are 44px tall on touch screens.

```tsx
import { Accordion } from "@/components/ouro/accordion/accordion";

<Accordion
  items={[
    { value: "storage", title: "How long does it keep?", content: "Three days in the fridge." },
    { value: "freeze", title: "Can I freeze it?", content: "Yes, for up to a month." },
  ]}
/>
<Accordion multiple defaultValue={["storage"]} items={items} />
```

- Use `Collapsible` instead for a single section that opens and closes.
- Use `Tabs` instead when exactly one section always shows and the titles fit in a row.

Props (* is required):
- className: string. Layout only: margins, width, grid placement (`mt-6`). Appearance classes warn in development.
- disabled: boolean. Keeps every item from opening or closing.
- headingLevel: 2 | 3 | 4 | 5 | 6 = 3. The outline level of each title, so the items sit in the page's heading structure: `headingLevel={2}` renders `<h2>`.
- items*: readonly AccordionItem[]. The items, in order.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.

And the props of at most one of these; mixing them is a type error.

Multiple. Several items open at once. The value is the list of open items.
- defaultValue: readonly string[] = []. The items open first, when the component keeps its own state.
- multiple*: true. Lets several items be open at once, and makes the value a list.
- onValueChange: ((value: string[]) => void). Called with the open items' values whenever one opens or closes.
- value: readonly string[]. The open items' values, when you control them. Pair it with `onValueChange`.

Single. One item open at a time (the default). The value is the open item's, or `null` when all are closed.
- defaultValue: string | null = none. The item open first, when the component keeps its own state.
- multiple: false. Lets several items be open at once, and makes the value a list.
- onValueChange: ((value: string | null) => void). Called with the open item's value, or `null` when the person closes it.
- value: string | null. The open item's value, or `null` for none, when you control it. Pair it with `onValueChange`.

```ts
interface AccordionItem {
  /** Identifies the item: `value`, `defaultValue` and `onValueChange` use it. Unique within the accordion. @default the item's index, as a string ("0", "1", …) */
  value?: string | undefined;
  /** The title, always visible. It is the button that opens the item, inside a heading. */
  title: ReactNode;
  /** What shows while the item is open. */
  content: ReactNode;
  /** Shows the item but keeps it from opening or closing. */
  disabled?: boolean | undefined;
  /** Why the item can't be opened or closed now. */
  disabledReason?: string | undefined;
}
```
