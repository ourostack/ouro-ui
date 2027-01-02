"use client";

import { type JSX, type MouseEvent, type Ref } from "react";
import { TouchTarget } from "@/registry/ouro/lib/ouro/touch-target";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

/** Props for {@link Reaction}. */
export interface ReactionProps {
  /** Spoken name of the emoji. */
  label: string;
  /** The emoji to draw. */
  emoji: string;
  /** Whether this is the person's own reaction. */
  mine?: boolean | undefined;
  /** Whether this reaction is unavailable. */
  disabled?: boolean | undefined;
  /** Called once with the original click event. */
  onPress?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
  /** The button element. */
  ref?: Ref<HTMLButtonElement> | undefined;
}

/**
 * An emoji button that reports whether it is the person's reaction.
 *
 * Use `ReactionRing` instead when offering a group of reactions.
 *
 * @group Actions
 * @example
 * <Reaction label="Fire" emoji="🔥" mine onPress={() => {}} />
 */
export function Reaction({ label, emoji, mine = false, disabled, onPress, ref }: ReactionProps): JSX.Element {
  // Stryker disable next-line StringLiteral: the name goes before this component's own messages, and it has none.
  useDevWarnings("Reaction", undefined);
  return (
    <button
      ref={ref}
      type="button"
      data-ouro="reaction"
      data-slot="reaction"
      data-ouro-control="reaction"
      data-ouro-part="root"
      data-ouro-surface={mine ? "" : undefined}
      aria-label={label}
      aria-pressed={mine}
      disabled={disabled}
      onClick={onPress}
      className="press relative box-border inline-flex size-[3.125em] min-h-[50px] min-w-[50px] shrink-0 items-center justify-center rounded-full border-0 p-0 text-[1em] text-foreground outline-ring outline-offset-2 focus-visible:outline-2 disabled:opacity-50 motion-safe:active:scale-(--ouro-press-scale) forced-colors:border forced-colors:border-solid"
      style={{ backgroundColor: mine ? "var(--accent)" : "transparent" }}
    >
      <TouchTarget />
      <span data-slot="reaction-emoji" aria-hidden="true" className="text-[1.875em] leading-none">{emoji}</span>
    </button>
  );
}
