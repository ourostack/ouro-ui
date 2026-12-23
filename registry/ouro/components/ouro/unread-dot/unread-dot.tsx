"use client";

import type { CSSProperties, HTMLAttributes, JSX } from "react";
import { cn } from "@/registry/ouro/lib/ouro/cn";

/** The props UnreadDot adds to the `<span>` attributes it passes through. */
export interface UnreadDotOwnProps {
  /** What screen readers hear for the dot, such as "Unread". A required prop. */
  label: string;
  /** Draws the dot. Pass `false` where a mark takes the dot's place: screen readers still hear `label`, and nothing is drawn. @default true */
  dot?: boolean | undefined;
}

// A circle by its own inline radius, not rounded-full, which an app may draw as a squircle capsule: at this size a
// squircle reads as a square. No class names "rounded", so no rule gives it a corner shape, and it adds no CSS.
const circle: CSSProperties = { borderRadius: "50%" };

/** Props for {@link UnreadDot}: its own props and the `<span>` attributes it passes through. */
export type UnreadDotProps = Omit<HTMLAttributes<HTMLSpanElement>, keyof UnreadDotOwnProps> & UnreadDotOwnProps;

/**
 * The dot that marks something unread: a small round dot in the theme's primary color, with a spoken label.
 * It stays a circle in an app that draws `rounded-full` as a squircle capsule.
 * ConversationList and Command draw it for their unread rows; use it for an unread mark of your own, such as
 * a chat row's mark slot.
 *
 * Use `Avatar`'s `presence` instead when the dot says whether a person is online, and `Badge` for a count.
 *
 * @claim "It stays a circle in" registry/ouro/components/ouro/unread-dot/unread-dot.test.tsx verify:testExists(registry/ouro/components/ouro/unread-dot/unread-dot.test.tsx::UnreadDot > stays a circle in an app that draws rounded-full as a squircle capsule)
 * @group Display
 * @see https://ui.ouroboros.bot/docs/unread-dot
 *
 * @example
 * <UnreadDot label="Unread" />
 */
export function UnreadDot(props: UnreadDotProps): JSX.Element {
  const { label, dot = true, className, ...rest } = props;
  // Without its dot it is only words for screen readers, out of the line's flow, so it adds no gap.
  if (!dot)
    return (
      <span data-slot="unread-dot" {...rest} data-ouro="unread-dot" className="sr-only">
        {label}
      </span>
    );
  return (
    <span data-slot="unread-dot" {...rest} data-ouro="unread-dot" className={cn("flex shrink-0 items-center", className)}>
      <span data-slot="unread-dot-mark" aria-hidden="true" className="size-ouro-2 bg-primary" style={circle} />
      <span data-slot="unread-dot-label" className="sr-only">{label}</span>
    </span>
  );
}
