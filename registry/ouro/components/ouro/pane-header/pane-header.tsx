"use client";

import type { HTMLAttributes, JSX, ReactNode, Ref } from "react";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

const pillClass =
  "flex h-11 shrink-0 items-center gap-1 rounded-[22px] border border-(--ouro-glass-rim) p-1.5 shadow-(--ouro-shadow-float) backdrop-blur-xl " +
  "bg-[color-mix(in_oklab,var(--ouro-glass)_var(--ouro-glass-tint),transparent)] " +
  "[@media(prefers-reduced-transparency:reduce)]:bg-(--ouro-glass-solid) [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none " +
  "contrast-more:bg-(--ouro-glass-solid) contrast-more:border-current contrast-more:backdrop-blur-none";

/** The props PaneHeader adds to the `<header>` attributes it passes through. */
export interface PaneHeaderOwnProps {
  /** What the pane is: its name, at the start. */
  title?: ReactNode;
  /** The pane's own controls, such as a filter or a view switch, after the title. */
  controls?: ReactNode;
  /** What a person does here, such as a call or a menu button, pinned to the end. */
  actions?: ReactNode;
  /** More in the row, after the controls and before the actions. */
  children?: ReactNode;
  /** Float the title (with the controls) and the actions as two glass pills, each 12 from the edge, the title's at the start and the actions' at the end, as a chat's header does. Off, the row is flat. */
  floating?: boolean | undefined;
  /** Layout only: margins, padding, width (`px-4 py-2`). Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLElement> | undefined;

  /** Not a prop. The pane's name is `title`: `<PaneHeader title="Calendar" />`. */
  heading?: { 'Use <PaneHeader title="Calendar" />': never };
  /** Not a prop. The buttons at the end are `actions`: `<PaneHeader actions={<Button>New</Button>} />`. */
  action?: { 'Use actions={<Button>New</Button>}': never };
}

/** Props for {@link PaneHeader}: its own props and the `<header>` attributes it passes through. */
export type PaneHeaderProps = Omit<HTMLAttributes<HTMLElement>, keyof PaneHeaderOwnProps | "title"> & PaneHeaderOwnProps;

/**
 * The one header at the top of a pane (a chat, a folder's list, a calendar, a feed, a side pane): a title, the
 * pane's own controls and its actions on one row, with the actions pinned to the end.
 *
 * Use `PageHeader` instead for the top of a whole page, `ChatHeader` for an open chat's people, and `Toolbar` for a
 * row of controls with no title.
 *
 * @group Layout
 * @see https://ui.ouroboros.bot/docs/pane-header
 *
 * @example
 * <PaneHeader title={<Heading level={2}>Calendar</Heading>} controls={<Button variant="plain">Today</Button>} actions={<Button>New event</Button>} />
 */
export function PaneHeader(props: PaneHeaderProps): JSX.Element {
  const {
    title,
    controls,
    actions,
    children,
    className,
    floating,
    // Guard props (hint types), dropped here so they never reach the DOM.
    heading,
    action,
    ...rest
  } = props;
  useAppearanceClassNameCheck(
    "PaneHeader",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; PaneHeader sets its own look from the theme`
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "PaneHeader",
    process.env.NODE_ENV !== "production"
      ? () => [
          heading !== undefined && ["heading is not a prop", '<PaneHeader title="Calendar" />'],
          action !== undefined && ["action is not a prop", "<PaneHeader actions={<Button>New</Button>} />"],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );
  if (floating) {
    return (
      <header data-slot="pane-header" {...rest} data-ouro="pane-header" data-floating="" className={cn("flex min-w-0 items-center gap-3 p-3 ouro-arrive", className)}>
        {title != null || controls != null || children != null ? (
          <div data-slot="pill" className={cn(pillClass, "min-w-0 shrink overflow-hidden")}>
            {title}
            {controls}
            {children}
          </div>
        ) : null}
        {actions != null ? (
          <div data-slot="actions" className={cn(pillClass, "ms-auto min-w-0 shrink-[0.05]")}>
            {actions}
          </div>
        ) : null}
      </header>
    );
  }
  return (
    <header data-slot="pane-header" {...rest} data-ouro="pane-header" className={cn("flex min-w-0 items-center gap-2 ouro-arrive", className)}>
      {title}
      {controls}
      {children}
      {actions != null ? (
        <span data-slot="actions" className="ms-auto flex shrink-0 items-center gap-1">
          {actions}
        </span>
      ) : null}
    </header>
  );
}
