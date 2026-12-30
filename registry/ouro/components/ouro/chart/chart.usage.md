# Chart

Generated from the source beside it and installed with it, so the two match.

A chart drawn in the theme's colors, which people can use without seeing it: a figure named by its `title`, a summary for screen readers, and a table of every value (visible with `showTable`). The plot is a tab stop, and the arrow keys move its tooltip from point to point. Each series is labeled in a legend with its own marker shape, so color is never the only cue.

```tsx
import { Chart } from "@/components/ouro/chart/chart";

<Chart
  title="Recipes cooked per month"
  data={months}
  categoryKey="month"
  config={{ cooked: { label: "Cooked" }, saved: { label: "Saved", tone: "chart-2" } }}
/>
```

- Use `Progress` instead for one value out of a total, and a table alone when readers need exact figures more than the shape of the data.

Pass `type` for bars, lines or areas, one per series in `config`. For anything else, pass a recharts chart as children with `<ChartTooltip />` and `<ChartLegend />` inside it, as in shadcn's charts; it draws with `var(--color-<key>)`. The marks Chart draws itself appear at once; your own `<Line>` or `<Bar>` keeps recharts' draw-in unless you pass `isAnimationActive={false}`.

Props (* is required):
- categoryKey*: keyof Row & string. The key in each row that names its category: the x axis and the table's first column.
- children: ReactNode. A recharts chart (`<LineChart>`) for anything `type` cannot draw. It gets `data`, the title as its name and the theme colors as `var(--color-<key>)`; add `<ChartTooltip />` and `<ChartLegend />` inside it.
- className: string. Layout only: the chart's height (`h-64`, `aspect-square`), margins. The plot is 16:9 until you set a height. Appearance classes warn in development.
- config*: ChartConfig<Row>. The series to draw, by their key in each row, with their labels and tones.
- data*: readonly Row[]. The rows to draw, one per category (a month, a recipe).
- description: ReactNode. A line under the title, such as the period: "January to June".
- formatValue: ((value: number, series: string) => string) = "1,250". Writes a value for the axis, the tooltip and the table, for other languages or units. `series` is the value's key in `config`, and `""` for the y axis, which all series share.
- hideTitle: boolean. Hides the title visually; screen readers still hear it.
- ref: Ref<HTMLElement>. Reaches the rendered element.
- showTable: boolean. Shows the data table under the chart. It is always there for screen readers.
- summary: ((info: ChartSummaryInfo) => string) = (info) => "Bar chart of Cooked and Saved by Month, 3 points. The table that follows lists every value.". What screen readers hear about the chart after its title, for other languages.
- title*: string. What the chart shows: "Recipes cooked per month". Its name for screen readers, shown above it. Required.
- type: "area" | "line" | "bar" = "bar". What to draw when there are no children: bars, lines or areas, one per series.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.

```ts
type ChartConfig<Row extends object = Record<string, unknown>> = { [Key in keyof Row & string]?: ChartSeries };
interface ChartSeries {
  /** What the series is called in the legend, the tooltip and the data table: "Recipes cooked". */
  label: string;
  /** The theme color: `chart-1` to `chart-5`, or a tone that means something (`destructive` for failures). Without it, series take `chart-1`, `chart-2` and so on, in order. */
  tone?: ChartTone | undefined;
}
interface ChartSummaryInfo {
  /** The chart's title. */
  title: string;
  /** What the props draw, or `undefined` for a chart passed as children. */
  type: ChartType | undefined;
  /** Each series' label, in config order. */
  series: string[];
  /** The category's label: the `config` label for `categoryKey`, or the key itself. */
  category: string;
  /** How many rows `data` has. */
  count: number;
}
type ChartTone = "chart-1" | "chart-2" | "chart-3" | "chart-4" | "chart-5" | "primary" | "destructive" | "success" | "warning";
type ChartType = "bar" | "line" | "area";
```

# ChartContainer

shadcn's name for `Chart`: the same component with the same props, so code ported from shadcn's chart docs finds it. Unlike shadcn's, it needs a `title`, `data` and `categoryKey`, which give the chart its name and its data table.

```tsx
import { ChartContainer } from "@/components/ouro/chart/chart";

<ChartContainer title="Recipes cooked" data={months} categoryKey="month" config={config}>
  <BarChart>
    <Bar dataKey="cooked" fill="var(--color-cooked)" />
    <ChartTooltip />
  </BarChart>
</ChartContainer>
```

- Use `Chart` instead in new code; it is the same component.

Props (* is required):
- categoryKey*: keyof Row & string. The key in each row that names its category: the x axis and the table's first column.
- children: ReactNode. A recharts chart (`<LineChart>`) for anything `type` cannot draw. It gets `data`, the title as its name and the theme colors as `var(--color-<key>)`; add `<ChartTooltip />` and `<ChartLegend />` inside it.
- className: string. Layout only: the chart's height (`h-64`, `aspect-square`), margins. The plot is 16:9 until you set a height. Appearance classes warn in development.
- config*: ChartConfig<Row>. The series to draw, by their key in each row, with their labels and tones.
- data*: readonly Row[]. The rows to draw, one per category (a month, a recipe).
- description: ReactNode. A line under the title, such as the period: "January to June".
- formatValue: ((value: number, series: string) => string) = "1,250". Writes a value for the axis, the tooltip and the table, for other languages or units. `series` is the value's key in `config`, and `""` for the y axis, which all series share.
- hideTitle: boolean. Hides the title visually; screen readers still hear it.
- ref: Ref<HTMLElement>. Reaches the rendered element.
- showTable: boolean. Shows the data table under the chart. It is always there for screen readers.
- summary: ((info: ChartSummaryInfo) => string) = (info) => "Bar chart of Cooked and Saved by Month, 3 points. The table that follows lists every value.". What screen readers hear about the chart after its title, for other languages.
- title*: string. What the chart shows: "Recipes cooked per month". Its name for screen readers, shown above it. Required.
- type: "area" | "line" | "bar" = "bar". What to draw when there are no children: bars, lines or areas, one per series.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.

```ts
type ChartConfig<Row extends object = Record<string, unknown>> = { [Key in keyof Row & string]?: ChartSeries };
interface ChartSeries {
  /** What the series is called in the legend, the tooltip and the data table: "Recipes cooked". */
  label: string;
  /** The theme color: `chart-1` to `chart-5`, or a tone that means something (`destructive` for failures). Without it, series take `chart-1`, `chart-2` and so on, in order. */
  tone?: ChartTone | undefined;
}
interface ChartSummaryInfo {
  /** The chart's title. */
  title: string;
  /** What the props draw, or `undefined` for a chart passed as children. */
  type: ChartType | undefined;
  /** Each series' label, in config order. */
  series: string[];
  /** The category's label: the `config` label for `categoryKey`, or the key itself. */
  category: string;
  /** How many rows `data` has. */
  count: number;
}
type ChartTone = "chart-1" | "chart-2" | "chart-3" | "chart-4" | "chart-5" | "primary" | "destructive" | "success" | "warning";
type ChartType = "bar" | "line" | "area";
```

# ChartLegend

The legend for a recharts chart inside `Chart`: each series' marker shape and label from the chart's `config`, under the plot. `Chart` adds it for you with `type` when it draws two or more series.

```tsx
import { ChartLegend } from "@/components/ouro/chart/chart";

<Chart title="Recipes" data={months} categoryKey="month" config={config}>
  <BarChart>
    <Bar dataKey="cooked" fill="var(--color-cooked)" />
    <Bar dataKey="saved" fill="var(--color-saved)" />
    <ChartLegend />
  </BarChart>
</Chart>
```

- Use `Chart` with `type` instead when bars, lines or areas are enough: it adds the legend itself.

Use it only inside a recharts chart passed to `Chart` as children.

# ChartTooltip

The tooltip for a recharts chart inside `Chart`: the category, then each series' marker, label and value from the chart's `config`, in the theme's popover colors. It follows the pointer, and the arrow keys when the plot has focus. `Chart` adds it for you with `type`.

```tsx
import { ChartTooltip } from "@/components/ouro/chart/chart";

<Chart title="Recipes cooked" data={months} categoryKey="month" config={config}>
  <LineChart>
    <Line dataKey="cooked" stroke="var(--color-cooked)" />
    <ChartTooltip />
  </LineChart>
</Chart>
```

- Use `Chart` with `type` instead when bars, lines or areas are enough: it adds the tooltip itself.

Use it only inside a recharts chart passed to `Chart` as children.
