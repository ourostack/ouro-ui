"use client";

import { Children, isValidElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type HTMLAttributes, type JSX, type Key, type ReactElement, type ReactNode, type Ref } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { CssPanel } from "@/registry/ouro/lib/ouro/css-panel";
import { cn } from "@/registry/ouro/lib/ouro/cn";

/** The props SuggestionMark adds to the `<span>` attributes it passes through. */
export interface SuggestionMarkOwnProps {
  /** The words the suggestion would replace, as they are in the text now. Leave it out for an insertion. */
  old?: string | undefined;
  /** The words the suggestion would put in. Leave it out for a deletion. */
  text?: string | undefined;
  /** Who suggests it, for a screen reader: "Copilot". */
  by: string;
  ref?: Ref<HTMLSpanElement> | undefined;
}

/** Props for {@link SuggestionMark}: its own props and the `<span>` attributes it passes through. */
export type SuggestionMarkProps = Omit<HTMLAttributes<HTMLSpanElement>, keyof SuggestionMarkOwnProps> & SuggestionMarkOwnProps;

/**
 * A suggested edit drawn in the text it would change: the old words struck through, the new words underlined after
 * Both are marked by their line, not only their colour, and a screen reader hears who suggests what.
 *
 * Use `SuggestedEdit` instead for the card the person decides on, and `Message` instead for text that is only said.
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/suggested-edit
 *
 * @example
 * <SuggestionMark by="Copilot" old="noon" text="1 pm" />
 */
export function SuggestionMark(props: SuggestionMarkProps): JSX.Element {
  const { old, text, by, className, ...rest } = props;
  const said = old && text ? `${by} suggests replacing "${old}" with "${text}"` : text ? `${by} suggests adding "${text}"` : `${by} suggests removing "${old ?? ""}"`;
  return (
    <span data-slot="suggested-edit-mark" {...rest} data-ouro="suggestion-mark" className={cn("rounded-ouro-sm bg-muted/60 px-0.5", className)}>
      <span data-slot="suggested-edit-said" className="sr-only">{said}</span>
      <span data-slot="suggested-edit-change" aria-hidden="true">
        {old ? <del data-slot="suggested-edit-old" className="text-[color-mix(in_oklab,var(--destructive)_55%,var(--foreground))] decoration-2">{old}</del> : null}
        {old && text ? " " : null}
        {text ? <ins data-slot="suggested-edit-new" className="text-[color-mix(in_oklab,var(--success)_55%,var(--foreground))] underline decoration-2 underline-offset-2">{text}</ins> : null}
      </span>
    </span>
  );
}

/** The props SuggestedEdit adds to the `<div>` attributes it passes through. */
export interface SuggestedEditOwnProps {
  /** Who suggests it: "Copilot". */
  by: string;
  /** A mark for who suggests it, drawn inside the card before its name. */
  leading?: ReactNode;
  /** The words it would replace. Leave it out for an insertion. */
  old?: string | undefined;
  /** The words it would put in. Leave it out for a deletion. */
  text?: string | undefined;
  /** The reason the agent gave, in its words. */
  why?: ReactNode;
  /**
   * The person changed those words after the suggestion was made, so it can't apply. The card says so and offers only
   * Reject.
   */
  stale?: boolean | undefined;
  /** The person accepts it. Never offered while `stale`. */
  onAccept?: (() => void) | undefined;
  /** The person rejects it. */
  onReject?: (() => void) | undefined;
  /** What Accept says. @default "Accept" */
  acceptLabel?: string | undefined;
  /** What Reject says. @default "Reject" */
  rejectLabel?: string | undefined;
  /** What the card says when `stale`. @default "You changed these words, so this can't be applied." */
  staleMessage?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;
}

/** Props for {@link SuggestedEdit}: its own props and the `<div>` attributes it passes through. */
export type SuggestedEditProps = Omit<HTMLAttributes<HTMLDivElement>, keyof SuggestedEditOwnProps> & SuggestedEditOwnProps;

/**
 * One edit an agent suggests to the person's reply box: who suggests it, the words it changes, why, and the person's
 * Accept and Reject. Only the person decides: the card calls `onAccept` when its Accept is pressed. A suggestion whose words the person
 * changed is stale: the card says so and offers only Reject.
 *
 * Use `SuggestionMark` instead for the change drawn inside running text, and `SuggestedEdits` instead for the
 * suggestions that wait together.
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/suggested-edit
 *
 * @example
 * <SuggestedEdit by="Copilot" old="noon" text="1 pm" why="Dana is out until 1 pm" onAccept={accept} onReject={reject} />
 */
export function SuggestedEdit(props: SuggestedEditProps): JSX.Element {
  const {
    by,
    old,
    text,
    why,
    stale = false,
    leading,
    onAccept,
    onReject,
    acceptLabel = "Accept",
    rejectLabel = "Reject",
    staleMessage = "You changed these words, so this can't be applied.",
    className,
    ...rest
  } = props;
  const titleId = useId();
  const reasonId = useId();
  return (
    <div
      data-slot="suggested-edit"
      {...rest}
      data-ouro="suggested-edit"
      data-state={stale ? "stale" : "open"}
      role="group"
      aria-labelledby={titleId}
      aria-describedby={why != null ? reasonId : undefined}
      className={cn("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-ouro-xl border border-solid border-border bg-card p-2.5 text-card-foreground", className)}
    >
      {leading != null ? <span data-slot="leading" aria-hidden="true" className="order-1 inline-flex shrink-0">{leading}</span> : null}
      <p id={titleId} data-slot="by" className="order-1 m-0 min-w-32 flex-1 text-(length:--text-sm) font-semibold text-foreground">
        {by} suggests
      </p>
      <p data-slot="change" className={cn("order-3 m-0 basis-full leading-normal wrap-break-word", stale && "opacity-90")}>
        <SuggestionMark by={by} old={old} text={text} />
      </p>
      {why != null ? (
        <p id={reasonId} data-slot="why" className="order-3 m-0 basis-full text-(length:--text-sm) text-muted-foreground">
          {why}
        </p>
      ) : null}
      {stale ? (
        <p data-slot="stale" className="order-3 m-0 basis-full text-(length:--text-sm) font-medium text-foreground">
          {staleMessage}
        </p>
      ) : null}
      <div data-slot="actions" className="order-2 flex gap-2">
        {stale ? null : (
          <Button type="button" size="sm" data-ouro-control="suggested-edit" data-ouro-part="accept" onClick={onAccept}>
            {acceptLabel}
          </Button>
        )}
        <Button type="button" size="sm" variant="outline" tone="secondary" data-ouro-control="suggested-edit" data-ouro-part="reject" onClick={onReject}>
          {rejectLabel}
        </Button>
      </div>
    </div>
  );
}

/** The props SuggestedEdits adds to the `<section>` attributes it passes through. */
export interface SuggestedEditsOwnProps {
  /** How many suggestions wait, for the count a screen reader hears when it changes. */
  count: number;
  /** What the count says, given the number. @default "N suggestion(s) waiting" */
  countLabel?: ((count: number) => string) | undefined;
  /** The cards: SuggestedEdit. */
  children?: ReactNode;
  ref?: Ref<HTMLElement> | undefined;
}

/** Props for {@link SuggestedEdits}: its own props and the `<section>` attributes it passes through. */
export type SuggestedEditsProps = Omit<HTMLAttributes<HTMLElement>, keyof SuggestedEditsOwnProps> & SuggestedEditsOwnProps;

const waiting = (count: number) => `${count} ${count === 1 ? "suggestion" : "suggestions"} waiting`;

/**
 * The cards of the suggestions waiting for the person, under a count that is also a polite live region, so a screen
 * reader hears "2 suggestions waiting" when one is decided. A card you drop eases closed so the others glide up, and
 * focus that was inside it moves to the next card's Accept (Reject when it is stale), else the previous card's, else
 * the list. Give each card a `key`, so the right card is the one that goes.
 *
 * Use `SuggestedEdit` instead for a single suggestion.
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/suggested-edit
 *
 * @example
 * <SuggestedEdits count={1}>
 *   <SuggestedEdit by="Copilot" old="noon" text="1 pm" />
 * </SuggestedEdits>
 */
export function SuggestedEdits(props: SuggestedEditsProps): JSX.Element {
  const { count, countLabel = waiting, children, className, ...rest } = props;
  const sectionRef = useRef<HTMLElement>(null);
  const current = useMemo(() => Children.toArray(children).filter(isValidElement), [children]);
  const keys = useMemo(() => new Set(current.map((card) => card.key)), [current]);
  const [seen, setSeen] = useState<ReactElement[]>(current);
  const [leaving, setLeaving] = useState<Leaving[]>([]);
  // A card the parent dropped stays, as it was, until its height has eased closed.
  if (seen !== current) {
    const dropped = seen.filter((card) => !keys.has(card.key) && !leaving.some((gone) => gone.card.key === card.key));
    const stillHere = leaving.filter((gone) => !keys.has(gone.card.key));
    const revived = stillHere.length !== leaving.length;
    // Stryker disable next-line ConditionalExpression,EqualityOperator: setting the same leaving list again changes nothing a person or a test can see
    if (dropped.length > 0 || revived) {
      const added = dropped.map((card) => ({ card, after: seen[seen.indexOf(card) - 1]?.key ?? null }));
      setLeaving([...stillHere, ...added]);
    }
    setSeen(current);
  }
  const shown = showing(current, leaving);
  // Focus left inside a card that is going moves to the next card's decision, the previous card's, or the list.
  useLayoutEffect(() => {
    const section = sectionRef.current;
    const focused = document.activeElement;
    if (!section || !focused) return;
    const cards = [...section.querySelectorAll<HTMLElement>(":scope > [data-slot='suggested-edit-slot']")];
    const at = cards.findIndex((card) => card.contains(focused) && card.hasAttribute("data-leaving"));
    if (at < 0) return;
    const live = (card: HTMLElement) => !card.hasAttribute("data-leaving");
    const target = cards.slice(at + 1).find(live) ?? cards.slice(0, at).reverse().find(live);
    const decision = target?.querySelector<HTMLElement>("[data-ouro-part='accept']") ?? target?.querySelector<HTMLElement>("[data-ouro-part='reject']");
    (decision ?? section).focus();
  });
  const none = count <= 0 && shown.length === 0;
  return (
    <section
      data-slot="suggested-edits"
      {...rest}
      ref={sectionRef}
      tabIndex={-1}
      data-ouro="suggested-edits"
      aria-label={countLabel(Math.max(count, 0))}
      className={cn("grid min-w-0 gap-0 outline-none", none ? "sr-only" : undefined, className)}
    >
      <p role="status" data-slot="count" className={cn("m-0 text-(length:--text-sm) font-semibold text-muted-foreground", none && "sr-only")}>
        {countLabel(Math.max(count, 0))}
      </p>
      {shown.map(({ card, gone }) => (
        <CardSlot key={card.key} gone={gone} onGone={() => setLeaving((now) => now.filter((one) => one.card.key !== card.key))}>
          {card}
        </CardSlot>
      ))}
    </section>
  );
}

interface Leaving {
  card: ReactElement;
  /** The key of the card above it when it was dropped, or null for the first. */
  after: Key | null;
}

/** The cards in order, with a dropped card back in below the card it followed. */
function showing(current: ReactElement[], leaving: Leaving[]): { card: ReactElement; gone: boolean }[] {
  const out = current.map((card) => ({ card, gone: false }));
  for (const one of leaving) {
    const above = out.findIndex((shown) => shown.card.key === one.after);
    out.splice(above + 1, 0, { card: one.card, gone: true });
  }
  return out;
}

/** A card's place in the list: its height eases closed when it goes (the shared CssPanel), so the cards below glide up instead of jumping. */
function CardSlot({ gone, onGone, children }: { gone: boolean; onGone: () => void; children: ReactNode }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const done = useRef(onGone);
  useLayoutEffect(() => {
    done.current = onGone;
  });
  useEffect(() => {
    const slot = ref.current;
    const panel = slot?.firstElementChild;
    if (!gone || !slot || !panel) return;
    // With reduced motion the transition is off, so nothing is left to wait for.
    if (panel.getAnimations().length === 0) {
      done.current();
      return;
    }
    const end = (event: Event) => {
      if (event.target === panel) done.current();
    };
    slot.addEventListener("transitionend", end);
    slot.addEventListener("transitioncancel", end);
    return () => {
      slot.removeEventListener("transitionend", end);
      slot.removeEventListener("transitioncancel", end);
    };
  }, [gone]);
  return (
    <div ref={ref} data-slot="suggested-edit-slot" data-leaving={gone ? "" : undefined} inert={gone} aria-hidden={gone ? true : undefined}>
      <CssPanel open={!gone} onFound={noop} contentClassName="pt-2">
        {children}
      </CssPanel>
    </div>
  );
}

const noop = () => {};
