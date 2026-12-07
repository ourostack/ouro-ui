"use client";

import type { JSX, ReactNode, Ref } from "react";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { CssPanel } from "@/registry/ouro/lib/ouro/css-panel";
import { chevronClass, mainClass, ownLook, rootClass, rowClass } from "@/registry/ouro/components/ouro/tree-row/tree-row-styles";

/** Props for {@link TreeRow}. */
export interface TreeRowProps {
  /** The row's name: text, or your own element when the name needs a hook or a mark. Give `toggleLabel` when it is not text. */
  label: ReactNode;
  /** What draws before the name: an icon, or your own face (a team's picture). */
  face?: ReactNode;
  /**
   * How many levels in, for a flat list of rows; each is 24px. Rows inside `children` are indented by their parent instead.
   * @claim "each is 24px" registry/ouro/components/ouro/tree-row/tree-row.test.tsx verify:testExists(registry/ouro/components/ouro/tree-row/tree-row.test.tsx::TreeRow > indents each depth by 24px)
   */
  depth?: number | undefined;
  /** Whether it is open. Leave it out for a leaf, which keeps the chevron's gutter empty so its name lines up with its siblings'. */
  expanded?: boolean | undefined;
  /** Called with the new state when the person opens or closes it: from the chevron, and from the whole row unless `onSelect` is set. */
  onToggle?: ((expanded: boolean) => void) | undefined;
  /** Names the chevron's button (`Collapse Builds`). */
  toggleLabel?: string | undefined;
  /** Whether it is the chosen row. */
  selected?: boolean | undefined;
  /** Called when the person chooses the row. Without it, a row with `expanded` opens and closes from the whole row. */
  onSelect?: (() => void) | undefined;
  /** At the end of the row, such as a count. */
  trailing?: ReactNode;
  /** The rows inside it, shown while it is open. */
  children?: ReactNode;
  /** Layout only: margins, width, grid placement (`mt-4`). Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. Ouro UI uses `selected`: `<TreeRow selected>`. */
  active?: { "Use <TreeRow selected>": never };
  /** Not a prop. Ouro UI uses `expanded`: `<TreeRow expanded>`. */
  open?: { "Use <TreeRow expanded>": never };
}

/**
 * One row of a tree, as in a sidebar of teams and their channels or of folders and their subfolders: a chevron gutter,
 * an indent per level, a soft fill while selected, and a count or mark at the end. Rows inside `children` open
 * and close with the same motion as Collapsible.
 *
 * Use `Collapsible` instead for one section of content under a title. Use `NavigationRail` instead for a few
 * top-level places that never nest.
 *
 * @group Lists
 * @see https://ui.ouroboros.bot/docs/tree-row
 *
 * @example
 * <TreeRow label="Builds" expanded onToggle={setOpen} toggleLabel="Collapse Builds" trailing="3">
 *   <TreeRow label="Nightly" selected onSelect={choose} />
 * </TreeRow>
 */
export function TreeRow(props: TreeRowProps): JSX.Element {
  const { label, face, depth = 0, expanded, onToggle, toggleLabel, selected = false, onSelect, trailing, children, className, ref } = props;
  useAppearanceClassNameCheck(
    "TreeRow",
    className,
    process.env.NODE_ENV !== "production"
      ? ownLook("TreeRow")
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  const branch = expanded !== undefined;
  const toggle = () => onToggle?.(!expanded);
  return (
    <div ref={ref} data-slot="tree-row" data-ouro="tree-row" className={cn(rootClass, className)}>
      <div data-slot="tree-row-header" className={rowClass} style={{ paddingInlineStart: depth * 24 }}>
        {branch ? (
          <button
            type="button"
            aria-label={toggleLabel ?? `${expanded ? "Collapse" : "Expand"}${typeof label === "string" ? ` ${label}` : ""}`}
            aria-expanded={expanded}
            data-ouro-control="tree-row"
            data-ouro-part="chevron"
            data-slot="tree-row-chevron"
            className={chevronClass}
            onClick={toggle}
          >
            <svg data-slot="tree-row-chevron-icon" aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ rotate: expanded ? "90deg" : "0deg" }} className="transition-[rotate] duration-(--ouro-duration-base) ease-(--ouro-ease-out) motion-reduce:transition-none">
              <path d="m6 4 4 4-4 4" />
            </svg>
          </button>
        ) : (
          <span data-slot="tree-row-spacer" aria-hidden="true" className="size-ouro-8 shrink-0 pointer-coarse:size-ouro-11" />
        )}
        <button
          type="button"
          aria-current={selected ? "true" : undefined}
          data-ouro-control="tree-row"
          data-ouro-part="main"
          data-slot="tree-row-main"
          className={mainClass}
          onClick={onSelect ?? (branch ? toggle : undefined)}
        >
          {face}
          <span data-slot="tree-row-label" className="min-w-0 flex-1 truncate">{label}</span>
          {trailing}
        </button>
      </div>
      {children ? (
        <CssPanel open={branch ? expanded : true} onFound={() => onToggle?.(true)} style={{ paddingInlineStart: 24 }}>
          {children}
        </CssPanel>
      ) : null}
    </div>
  );
}
