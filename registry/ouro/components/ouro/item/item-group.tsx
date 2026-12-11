"use client";

import { Children, isValidElement, type HTMLAttributes, type JSX, type ReactNode, type Ref, useId } from "react";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useDevWarnings, type DevWarning } from "@/registry/ouro/lib/ouro/use-dev-messages";

/** How many items sit side by side in an {@link ItemGroup} row. */
export type ItemGroupColumnCount = 1 | 2 | 3;

/** Column counts for {@link ItemGroup} by viewport breakpoint: `base`, `sm`, `md` and `lg`. */
export interface ItemGroupResponsiveColumns {
  /** Column count below `sm`. @default 1 */
  base?: ItemGroupColumnCount | (number & { "Use 1, 2 or 3": never }) | undefined;
  /** Column count from `sm` up. */
  sm?: ItemGroupColumnCount | (number & { "Use 1, 2 or 3": never }) | undefined;
  /** Column count from `md` up. */
  md?: ItemGroupColumnCount | (number & { "Use 1, 2 or 3": never }) | undefined;
  /** Column count from `lg` up. */
  lg?: ItemGroupColumnCount | (number & { "Use 1, 2 or 3": never }) | undefined;
}

/** A fixed column count or a responsive breakpoint map for {@link ItemGroup}. */
export type ItemGroupColumns =
  | ItemGroupColumnCount
  | ItemGroupResponsiveColumns
  | (number & { "Use 1, 2, 3 or { sm: 2, lg: 3 }": never });

/** The props ItemGroup adds to the div attributes it passes through. */
export interface ItemGroupOwnProps {
  /**
   * A short label above the list that also names it for screen readers: "Bearer
   * credentials". Without one, name the list with `aria-label`.
   */
  label?: string | undefined;
  /**
   * The rows: `Item`s. Each one becomes a list item.
   *
   * @claim "Each one becomes a list item" registry/ouro/components/ouro/item/item-group.test.tsx verify:testExists(registry/ouro/components/ouro/item/item-group.test.tsx::ItemGroup > is a list labelled by its label, with each Item a list item)
   */
  children?: ReactNode;
  /**
   * What to show in place of the list when there are no rows: a sentence, or an `Empty`.
   *
   * @claim "What to show in place of" registry/ouro/components/ouro/item/item-group.test.tsx verify:testExists(registry/ouro/components/ouro/item/item-group.test.tsx::ItemGroup > shows empty, outside any list, when there are no rows)
   * @claim "What to show in place of" registry/ouro/components/ouro/item/item-group.test.tsx verify:testExists(registry/ouro/components/ouro/item/item-group.test.tsx::ItemGroup > renders nothing for the list with no rows and no empty)
   */
  empty?: ReactNode;
  /**
   * `divided` draws a line between rows; `outline` frames them in a bordered surface and
   * pads them, as in a settings screen; `plain` has neither.
   * @default "divided"
   */
  variant?: "divided" | "outline" | "plain" | (string & { 'Use "divided", "outline" or "plain"': never }) | undefined;
  /**
   * How many items sit side by side: `1`, `2` or `3`, or a responsive map by viewport
   * breakpoint (`{ sm: 2, lg: 3 }`). Defaults to a single column; multi-column layouts
   * switch to a CSS grid with row hairlines and no dangling borders on short last rows.
   * @default 1
   * @claim "Defaults to a single column" registry/ouro/components/ouro/item/item-group.test.tsx verify:testExists(registry/ouro/components/ouro/item/item-group.test.tsx::ItemGroup > arranges rows in two or three columns with row hairlines and no dangling border on a short last row)
   * @claim "Defaults to a single column" registry/ouro/components/ouro/item/item-group.test.tsx verify:testExists(registry/ouro/components/ouro/item/item-group.test.tsx::ItemGroup > changes column count and row hairlines across responsive breakpoints)
   */
  columns?:
    | ItemGroupColumnCount
    | ItemGroupResponsiveColumns
    | (number & { "Use 1, 2, 3 or { sm: 2, lg: 3 }": never })
    | undefined;
  /** Renders an ordered list (`<ol>`), for rows whose order means something, such as steps. */
  ordered?: boolean | undefined;
  /** Layout only: margins, width, grid placement (`mt-4`). Appearance classes warn in development; use `variant`. */
  className?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. Ouro UI uses `label`: `<ItemGroup label="Bearer credentials">`. */
  title?: { 'Use <ItemGroup label="Bearer credentials">': never };
  /** Not a prop. ItemGroup takes Items as children: `{rows.map((row) => <Item key={row.id} title={row.name} />)}`. */
  items?: { "Use children: {rows.map((row) => <Item key={row.id} title={row.name} />)}": never };
  /** Not a prop. Lines between rows are the default, `variant="divided"`. */
  divided?: { 'Use <ItemGroup variant="divided">': never };
}

/** Props for {@link ItemGroup}: its own props and the div attributes it passes through. */
export type ItemGroupProps = Omit<HTMLAttributes<HTMLDivElement>, keyof ItemGroupOwnProps> & ItemGroupOwnProps;

// The group sets its Items' frame: no outline of their own, and padding in an outlined group.
// A row a person chooses keeps its padding and corners in a divided or plain group, so its selected colour has room.
const choosable = "[&_[data-ouro=item][data-choosable]]:rounded-ouro-lg [&_[data-ouro=item][data-choosable]]:px-3";
const plain =
  "[&_[data-ouro=item]]:rounded-none [&_[data-ouro=item]]:border-0 [&_[data-ouro=item]]:px-0 [&_[data-ouro=item]:where([data-linked])]:px-2 " + choosable;
// The outlined group doesn't clip what is in it: clipping a whole live list to a squircle repaints all of it on each change (#2349).
// Its first and last rows round their own outer corners to its radius less its border, and clip only their own highlight.
const outlineEnds =
  "[&>li:first-child]:overflow-clip [&>li:first-child]:rounded-t-[calc(var(--radius-ouro-xl)-1px)] " +
  "[&>li:last-child]:overflow-clip [&>li:last-child]:rounded-b-[calc(var(--radius-ouro-xl)-1px)]";
const variants = {
  divided: "[&>li:not(:last-child)]:border-b [&>li]:border-border " + plain,
  outline:
    "rounded-ouro-xl border border-border bg-card [--ouro-scroller-surface:var(--card)] [--ouro-message-list-bubble-default:var(--muted)] text-card-foreground [&>li:not(:last-child)]:border-b [&>li]:border-border " +
    outlineEnds +
    " [&_[data-ouro=item]]:rounded-none [&_[data-ouro=item]]:border-0 [&_[data-ouro=item]]:px-4",
  plain,
} as const;

const gridDividerBaseClass =
  "[&>li]:border-border [&>li:nth-child(2)]:border-t-(length:--ouro-ig-r2) [&>li:nth-child(3)]:border-t-(length:--ouro-ig-r3) [&>li:nth-child(n+4)]:border-t ";

const gridVariantClasses = {
  divided: gridDividerBaseClass + plain,
  outline:
    "rounded-ouro-xl border border-border bg-card [--ouro-scroller-surface:var(--card)] [--ouro-message-list-bubble-default:var(--muted)] text-card-foreground px-4 py-1 " +
    gridDividerBaseClass +
    plain,
  plain,
} as const;

const columnBreakpoints = ["base", "sm", "md", "lg"] as const;
type ColumnBreakpoint = (typeof columnBreakpoints)[number];

const columnGridClasses: Record<ColumnBreakpoint, Record<ItemGroupColumnCount, string>> = {
  base: { 1: "grid-cols-1", 2: "grid-cols-2", 3: "grid-cols-3" },
  sm: { 1: "sm:grid-cols-1", 2: "sm:grid-cols-2", 3: "sm:grid-cols-3" },
  md: { 1: "md:grid-cols-1", 2: "md:grid-cols-2", 3: "md:grid-cols-3" },
  lg: { 1: "lg:grid-cols-1", 2: "lg:grid-cols-2", 3: "lg:grid-cols-3" },
};

// In a multi-column grid (up to 3 columns), items 4+ are always below the first row, while
// items 2 and 3 draw a top hairline only when the active breakpoint's column count puts them on row 2+.
const columnDividerClasses: Record<ColumnBreakpoint, Record<ItemGroupColumnCount, string>> = {
  base: {
    1: "[--ouro-ig-r2:1px] [--ouro-ig-r3:1px]",
    2: "[--ouro-ig-r2:0px] [--ouro-ig-r3:1px]",
    3: "[--ouro-ig-r2:0px] [--ouro-ig-r3:0px]",
  },
  sm: {
    1: "sm:[--ouro-ig-r2:1px] sm:[--ouro-ig-r3:1px]",
    2: "sm:[--ouro-ig-r2:0px] sm:[--ouro-ig-r3:1px]",
    3: "sm:[--ouro-ig-r2:0px] sm:[--ouro-ig-r3:0px]",
  },
  md: {
    1: "md:[--ouro-ig-r2:1px] md:[--ouro-ig-r3:1px]",
    2: "md:[--ouro-ig-r2:0px] md:[--ouro-ig-r3:1px]",
    3: "md:[--ouro-ig-r2:0px] md:[--ouro-ig-r3:0px]",
  },
  lg: {
    1: "lg:[--ouro-ig-r2:1px] lg:[--ouro-ig-r3:1px]",
    2: "lg:[--ouro-ig-r2:0px] lg:[--ouro-ig-r3:1px]",
    3: "lg:[--ouro-ig-r2:0px] lg:[--ouro-ig-r3:0px]",
  },
};

function isColumnCount(value: unknown): value is ItemGroupColumnCount {
  return value === 1 || value === 2 || value === 3;
}

function resolveColumns(columnsProp: ItemGroupColumns | undefined): {
  multiColumn: boolean;
  counts: Partial<Record<ColumnBreakpoint, ItemGroupColumnCount>>;
} {
  if (typeof columnsProp === "number") {
    return isColumnCount(columnsProp) && columnsProp > 1
      ? { multiColumn: true, counts: { base: columnsProp } }
      : { multiColumn: false, counts: {} };
  }
  if (typeof columnsProp === "object" && columnsProp !== null) {
    const counts: Partial<Record<ColumnBreakpoint, ItemGroupColumnCount>> = {};
    for (const bp of columnBreakpoints) {
      const value = columnsProp[bp];
      if (isColumnCount(value)) counts[bp] = value;
    }
    if (!Object.values(counts).some((count) => count > 1)) return { multiColumn: false, counts: {} };
    if (counts.base === undefined) counts.base = 1;
    return { multiColumn: true, counts };
  }
  return { multiColumn: false, counts: {} };
}

function columnWarnings(columnsProp: ItemGroupColumns | undefined): DevWarning[] {
  if (columnsProp === undefined) return [];
  if (typeof columnsProp === "number") {
    return isColumnCount(columnsProp)
      ? []
      : [[`columns={${String(columnsProp)}} is not a column count; use 1, 2, 3 or { sm: 2, lg: 3 }`, "<ItemGroup columns={{ sm: 2, lg: 3 }}>"]];
  }
  if (typeof columnsProp === "object" && columnsProp !== null) {
    return Object.entries(columnsProp).flatMap(([key, value]): DevWarning[] => {
      if (value === undefined) return [];
      if (!(columnBreakpoints as readonly string[]).includes(key)) {
        return [[`columns.${key} is not a breakpoint; use base, sm, md or lg`, "<ItemGroup columns={{ sm: 2, lg: 3 }}>"]];
      }
      if (!isColumnCount(value)) {
        return [[`columns.${key}={${String(value)}} is not a column count; use 1, 2 or 3`, "<ItemGroup columns={{ sm: 2, lg: 3 }}>"]];
      }
      return [];
    });
  }
  return [[`columns={${String(columnsProp)}} is not a column count; use 1, 2, 3 or { sm: 2, lg: 3 }`, "<ItemGroup columns={{ sm: 2, lg: 3 }}>"]];
}

/**
 * A list of `Item` rows, with an optional label that names it, lines between the rows, and
 * what to show when it is empty. It wraps each Item in an `<li>`, so screen readers count
 * the rows.
 *
 * Use `Stack` instead to space out content that is not a list of rows, and a grid of
 * `Card`s for larger tiles.
 *
 * @group Lists
 * @see https://ui.ouroboros.bot/docs/item-group
 *
 * @example
 * <ItemGroup label="Bearer credentials" empty="No active bearer credentials.">
 *   {credentials.map((credential) => (
 *     <Item key={credential.id} title={credential.name} description={credential.scopes} actions={<Button>Revoke</Button>} />
 *   ))}
 * </ItemGroup>
 * @claim "It wraps each Item in an" registry/ouro/components/ouro/item/item-group.test.tsx verify:testExists(registry/ouro/components/ouro/item/item-group.test.tsx::ItemGroup > is a list labelled by its label, with each Item a list item)
 */
export function ItemGroup(props: ItemGroupProps): JSX.Element {
  const { label, children, empty, variant: variantProp = "divided", columns: columnsProp, ordered, className, title, items, divided, ...rest } = props;
  const labelId = useId();
  const variant = Object.hasOwn(variants, variantProp) ? (variantProp as keyof typeof variants) : "divided";
  const { multiColumn, counts } = resolveColumns(columnsProp);
  const rows = Children.toArray(children);
  useAppearanceClassNameCheck(
    "ItemGroup",
    className,
    process.env.NODE_ENV !== "production" ? '<ItemGroup variant="outline">' : /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "ItemGroup",
    process.env.NODE_ENV !== "production"
      ? () => [
          !label &&
            !rest["aria-label"] &&
            !rest["aria-labelledby"] && [
              "the list has no name",
              '<ItemGroup label="Bearer credentials">, or aria-label="…" to name it without showing a label',
            ],
          variant !== variantProp && [
            `variant="${String(variantProp)}" is not a variant; use "divided", "outline", "plain"`,
            '<ItemGroup variant="divided">',
          ],
          ...columnWarnings(columnsProp),
          title !== undefined && ["title is not a prop", `<ItemGroup label="${String(title)}">`],
          items !== undefined && [
            "items is not a prop; ItemGroup takes Items as children",
            "<ItemGroup>{rows.map((row) => <Item key={row.id} title={row.name} />)}</ItemGroup>",
          ],
          divided !== undefined && ["divided is not a prop", '<ItemGroup variant="divided">'],
          rows.some((row) => isValidElement<{ as?: unknown }>(row) && row.props.as === "li") && [
            '<Item as="li"> puts a list item inside the list item ItemGroup already wraps each row in',
            '<Item title="…"> without as',
          ],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );
  const { "aria-label": ariaLabel, "aria-labelledby": ariaLabelledBy, ...wrapper } = rest;
  const List = ordered ? "ol" : "ul";
  return (
    <div {...wrapper} data-ouro="item-group" className={cn("group/item-group flex min-w-0 flex-col gap-2", className)}>
      {label && (
        // Lined up with the rows' text when they keep padding to show a selected row.
        <div id={labelId} className={cn("text-sm font-medium text-muted-foreground", variant !== "outline" && "group-has-[[data-choosable]]/item-group:px-3")}>
          {label}
        </div>
      )}
      {rows.length > 0 ? (
        <List
          aria-label={ariaLabel}
          aria-labelledby={label ? labelId : ariaLabelledBy}
          className={cn(
            "m-0 list-none p-0",
            multiColumn
              ? [
                  "grid gap-x-6",
                  gridVariantClasses[variant],
                  columnBreakpoints.flatMap((bp) => {
                    const count = counts[bp];
                    return count ? [columnGridClasses[bp][count], columnDividerClasses[bp][count]] : [];
                  }),
                ]
              : ["flex flex-col", variants[variant]],
          )}
        >
          {rows.map((row, index) => (
            <li key={isValidElement(row) ? row.key : index} className="m-0 min-w-0 p-0">
              {row}
            </li>
          ))}
        </List>
      ) : (
        empty && <div className="text-sm text-muted-foreground">{empty}</div>
      )}
    </div>
  );
}
