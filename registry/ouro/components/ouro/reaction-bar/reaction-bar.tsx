"use client";

import { glideTiming, moveFrames, widthFrames } from "@/registry/ouro/lib/ouro/glide-timing";
import { useCallback, useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type JSX, type MouseEvent, type ReactNode, type Ref, type RefObject, type SVGProps } from "react";
import { Badge } from "@/registry/ouro/components/ouro/badge/badge";
import { Emoji, type EmojiCatalogue } from "@/registry/ouro/components/ouro/emoji/emoji";
import { catalogueIndex } from "@/registry/ouro/components/ouro/emoji/emoji-styles";
import { Tooltip } from "@/registry/ouro/components/ouro/tooltip/tooltip";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useFocusHandoff } from "@/registry/ouro/lib/ouro/focus-handoff";
import { lastPress } from "@/registry/ouro/lib/ouro/last-input";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";
import { useOptimisticAction } from "@/registry/ouro/lib/ouro/use-optimistic-action";
import { useDevWarnings, type DevWarning } from "@/registry/ouro/lib/ouro/use-dev-messages";

/** A reaction someone can add: its key, its spoken name and what it shows. */
export interface ReactionOption {
  /** Identifies the reaction ("like"); `onReact` receives it. */
  key: string;
  /** What screen readers hear for it ("Like"). */
  label: string;
  /** What it shows: an emoji ("👍") or an icon element. Screen readers hear `label` instead. */
  emoji: ReactNode;
}

/** A reaction on a message, with how many people chose it. */
export interface Reaction extends ReactionOption {
  /** How many people reacted this way. */
  count: number;
  /** The person using the app is one of them: the reaction is pressed and tinted. */
  mine?: boolean | undefined;
  /**
   * Who reacted, shown in a tooltip on hover and keyboard focus, which screen readers hear as its
   * description: "You and Riley Example". A tooltip never opens on touch, so keep the count
   * meaningful without it. Without it, the tooltip shows the reaction's name.
   *
   * @claim "A tooltip never opens on touch" registry/ouro/components/ouro/tooltip/tooltip.test.tsx verify:testExists(registry/ouro/components/ouro/tooltip/tooltip.test.tsx::Tooltip > never opens after a touch on the trigger, even when the touch focuses it)
   * @claim "screen readers hear as its description" registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx::ReactionBar > shows who reacted in a tooltip on hover and keyboard focus, read as the reaction's description, and after a read-only one)
   */
  tooltip?: string | undefined;
}

/** A reaction on a message, by the emoji it is, for a ReactionBar with a `catalogue`. */
export interface CatalogueReaction {
  /** The emoji's id in the catalogue, or a tone's id (`"thumbs-up-tone3"`); `onReact` receives it. */
  key: string;
  /** How many people reacted this way. */
  count: number;
  /** The person using the app is one of them: the reaction is pressed and tinted. */
  mine?: boolean | undefined;
  /** What screen readers hear for it. @default the emoji's name in the catalogue */
  label?: string | undefined;
  /**
   * Who reacted, shown in a tooltip on hover and keyboard focus, which screen readers hear as its
   * description: "You and Riley Example". A tooltip never opens on touch, so keep the count
   * meaningful without it. Without it, the tooltip shows the reaction's name.
   *
   * @claim "A tooltip never opens on touch" registry/ouro/components/ouro/tooltip/tooltip.test.tsx verify:testExists(registry/ouro/components/ouro/tooltip/tooltip.test.tsx::Tooltip > never opens after a touch on the trigger, even when the touch focuses it)
   * @claim "screen readers hear as its description" registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx::ReactionBar > shows who reacted in a tooltip on hover and keyboard focus, read as the reaction's description, and after a read-only one)
   */
  tooltip?: string | undefined;
  /**
   * What it shows when the catalogue has no emoji with this id, such as an emoji the catalogue dropped. @default the id as a `:token:`
   *
   * @claim "What it shows when the catalogue has no emoji" registry/ouro/components/ouro/reaction-bar/reaction-bar.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.catalogue.test.tsx::ReactionBar with a catalogue > shows a reaction the catalogue lacks as the app's fallback, else as its id, and names it in development)
   */
  emoji?: ReactNode;
}

/** The props ReactionBar adds to the `<div>` attributes it passes through, whichever way its reactions come. */
export interface ReactionBarOwnProps {
  /**
   * The message's reactions, in the order they show: each with its own emoji, or, with
   * `catalogue`, by emoji id.
   *
   * @claim "each with its own emoji, or" registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx::ReactionBar > shows each reaction as a toggle button named by its label and count)
   * @claim "each with its own emoji, or" registry/ouro/components/ouro/reaction-bar/reaction-bar.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.catalogue.test.tsx::ReactionBar with a catalogue > draws each reaction and quick reaction as the catalogue's image, named by the emoji's name and count)
   */
  reactions: readonly Reaction[] | readonly CatalogueReaction[];
  /**
   * Reactions offered for a single press, after the counts: each with its own emoji, or, with
   * `catalogue`, an emoji's id. One that is already in `reactions` shows there instead, and an
   * id the catalogue lacks is left out. Shown only with `onReact`.
   *
   * @claim "after the counts: each with its own emoji" registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx::ReactionBar > offers quick reactions that are not there yet, and moves one to the counts once chosen)
   * @claim "after the counts: each with its own emoji" registry/ouro/components/ouro/reaction-bar/reaction-bar.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.catalogue.test.tsx::ReactionBar with a catalogue > offers quick reactions by id that are not there yet, leaving out ids the catalogue lacks)
   * @claim "an id the catalogue lacks is left out" registry/ouro/components/ouro/reaction-bar/reaction-bar.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.catalogue.test.tsx::ReactionBar with a catalogue > offers quick reactions by id that are not there yet, leaving out ids the catalogue lacks)
   */
  quick?: readonly (ReactionOption | string)[] | undefined;
  /**
   * An image emoji catalogue, the same as the app's `EmojiPicker`: reactions and quick
   * reactions then go by emoji id, each showing the catalogue's image, named by the emoji's
   * name, an animated one playing while its button is under the mouse or in focus.
   *
   * @claim "each showing the catalogue's image, named" registry/ouro/components/ouro/reaction-bar/reaction-bar.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.catalogue.test.tsx::ReactionBar with a catalogue > draws each reaction and quick reaction as the catalogue's image, named by the emoji's name and count)
   * @claim "an animated one playing while" registry/ouro/components/ouro/reaction-bar/reaction-bar.catalogue.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.catalogue.test.tsx::ReactionBar with a catalogue > plays an animated reaction while its button is under the mouse or in focus, and never with reduced motion)
   */
  catalogue?: EmojiCatalogue | undefined;
  /**
   * Called with a reaction's key when it is pressed, to add the person's reaction or take
   * it back. The click event comes second, so the app can check `event.isTrusted` before
   * it acts. Without it the reactions are read-only.
   */
  onReact?: ((key: string, event: MouseEvent<HTMLElement>) => void | Promise<unknown>) | undefined;
  /**
   * Shows a press at once, as the person's reaction added or taken back, and keeps it until the promise `onReact` returns settles; update `reactions` before it does.
   * While one waits, the group carries `data-ouro-pending` and `aria-busy`. If the promise rejects, the press is undone and the reason
   * (the error's message, or `describeError`'s words) shows beside the reactions, announced politely. Use it when the server may refuse; without it the app updates `reactions` itself.
   *
   * @example
   * <ReactionBar reactions={reactions} optimistic onReact={(key) => api.react(messageId, key)} />
   * @claim "undone and the reason" registry/ouro/components/ouro/reaction-bar/reaction-bar.optimistic.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.optimistic.test.tsx::ReactionBar optimistic > shows a press at once, marks the group pending, and keeps it once the promise settles)
   * @claim "the press is undone and the reason" registry/ouro/components/ouro/reaction-bar/reaction-bar.optimistic.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.optimistic.test.tsx::ReactionBar optimistic > undoes a refused press and says why, announced politely)
   */
  optimistic?: boolean | undefined;
  /** Turns a refused press into the words shown beside the reactions, with `optimistic`. @default the error's message */
  describeError?: ((error: unknown) => string) | undefined;
  /**
   * Called when the "Add reaction" button at the end is pressed, to open the app's own
   * reaction picker. The button shows only with `onMore`. Anchor the picker to
   * `event.currentTarget`, and pass `moreOpen` while it is open.
   */
  onMore?: ((event: MouseEvent<HTMLElement>) => void) | undefined;
  /**
   * Whether the picker that `onMore` opens is open, so the "Add reaction" button says so
   * (`aria-expanded`).
   */
  moreOpen?: boolean | undefined;
  /** The "Add reaction" button's name and tooltip, for other languages. @default "Add reaction" */
  moreLabel?: string | undefined;
  /** Keeps the counts but turns off reacting, for example while the app is offline. */
  disabled?: boolean | undefined;
  /**
   * Turns reacting off and says why: `disabledReason="You're offline"`. The counts stay and the
   * reaction buttons stay focusable; pressing one does nothing and its tooltip gives the reason. Use it instead of `disabled` whenever the person can be told why.
   * It wins over `disabled`.
   *
   * @example
   * <ReactionBar reactions={reactions} onReact={react} disabledReason={offline ? "You're offline" : undefined} />
   */
  disabledReason?: string | undefined;
  /** What screen readers hear for the group, for other languages. @default "Reactions" */
  label?: string | undefined;
  /** What screen readers hear after a read-only reaction that is the person's own. @default "including you" */
  mineLabel?: string | undefined;
  /** Layout only: margins, placement (`mt-1`). Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. A pressed reaction calls `onReact`: `<ReactionBar onReact={(key) => react(key)}>`. */
  onReactionClick?: { 'Use onReact={(key) => react(key)}': never };
  /** Not a prop. The reactions are `reactions`: `<ReactionBar reactions={message.reactions}>`. */
  items?: { 'Use reactions={message.reactions}': never };
  /** Not a prop. The "Add reaction" button calls `onMore`: `<ReactionBar onMore={openPicker}>`. */
  onAddReaction?: { 'Use onMore={openPicker}': never };
}

/** Props for {@link ReactionBar}: its own props and the `<div>` attributes it passes through. */
export type ReactionBarProps = Omit<HTMLAttributes<HTMLDivElement>, keyof ReactionBarOwnProps> & ReactionBarOwnProps;

/**
 * A message's reactions: each one's emoji and how many chose it, with the person's own
 * pressed and tinted, and quick reactions to add with a single press. Pressing a reaction
 * calls `onReact` with its key, so the app adds the person's reaction or takes it back.
 * Each reaction is a toggle button (`aria-pressed`) that screen readers hear by name and
 * count ("Like, 3"), with a tooltip of its name, or of who reacted (`tooltip`, which screen
 * readers hear as its description). Without `onReact` the reactions are read-only, and with nothing to show
 * it renders nothing. `onMore` adds an "Add reaction" button at the end, with a tooltip,
 * that opens the app's own picker. When the app drops a reaction as it is pressed, keyboard focus
 * moves to the next button in the bar, or to the one before it when none follows. With `optimistic`,
 * a reaction that comes back because the app refused to remove it takes focus back, unless the person has
 * pressed or typed anything, or focus has moved, since.
 *
 * With `catalogue`, reactions go by emoji id and show the catalogue's images, as `EmojiPicker`
 * with the same catalogue chooses them.
 *
 * Place it in `Message`'s `attachments`. Use `ToggleGroup` instead for a choice between
 * options, and `Badge` for a single count.
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/reaction-bar
 *
 * @example
 * <ReactionBar reactions={message.reactions} quick={quickReactions} onReact={(key) => toggleReaction(message.id, key)} />
 * <ReactionBar reactions={message.reactions} onReact={react} onMore={(event) => openPicker(event.currentTarget)} moreOpen={pickerOpen} />
 * <ReactionBar catalogue={catalogue} reactions={[{ key: "party", count: 2, mine: true }]} quick={["like", "heart"]} onReact={react} />
 * @claim "reactions: each one's emoji and" registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx::ReactionBar > shows each reaction as a toggle button named by its label and count)
 * @claim "reactions: each one's emoji and" registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx::ReactionBar > tints the person's own reaction)
 * @claim "reactions: each one's emoji and" registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx::ReactionBar > offers quick reactions that are not there yet, and moves one to the counts once chosen)
 * @claim "Each reaction is a toggle button" registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx::ReactionBar > shows each reaction as a toggle button named by its label and count)
 * @claim "Without `onReact` the reactions are" registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx::ReactionBar > is read-only without onReact, and says which reaction is yours)
 * @claim "Without `onReact` the reactions are" registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx::ReactionBar > renders nothing with nothing to show)
 * @claim "`onMore` adds an" registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx::ReactionBar > adds an Add reaction button with onMore, last, that opens the app's picker)
 * @claim "moves to the next button in the bar" registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.test.tsx::ReactionBar > hands focus to the next button when a press removes a reaction, or to the one before when none follows)
 * @claim "a reaction that comes back because" registry/ouro/components/ouro/reaction-bar/reaction-bar.optimistic.test.tsx verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.optimistic.test.tsx::ReactionBar optimistic with a refused removal > gives focus back to the reaction that is still there) verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.optimistic.test.tsx::ReactionBar optimistic with a refused removal > leaves focus where the person has moved it since) verify:testExists(registry/ouro/components/ouro/reaction-bar/reaction-bar.optimistic.test.tsx::ReactionBar optimistic with a refused removal > leaves focus alone after a %s, since the person has gone on)
 */
export function ReactionBar(props: ReactionBarProps): JSX.Element | null {
  const {
    reactions,
    quick,
    catalogue,
    onReact,
    onMore,
    moreOpen,
    moreLabel = "Add reaction",
    disabled = false,
    disabledReason,
    optimistic = false,
    describeError,
    label = "Reactions",
    mineLabel = "including you",
    className,
    // Guard props (hint types), dropped here so they never reach the DOM.
    onReactionClick,
    items,
    onAddReaction,
    ref,
    ...rest
  } = props;
  const id = useId();
  const bar = useRef<HTMLDivElement | null>(null);
  // A reaction nobody has left goes as it is pressed, and the bar goes with its last one: each hands focus on.
  const mergedRef = useMergedRef(useMergedRef(ref, bar), useFocusHandoff<HTMLDivElement>());
  const handoff = useFocusHandoff<HTMLButtonElement & HTMLSpanElement>();
  const gone = useRef<Gone | undefined>(undefined);
  const reactionRef = useCallback(
    (element: HTMLButtonElement & HTMLSpanElement) => {
      const leave = handoff(element) as () => void;
      return () => {
        const focused = element.contains(document.activeElement);
        leave();
        if (!focused) return;
        const left: Gone = { slot: element.dataset.glide!, to: undefined };
        gone.current = left;
        forgetOnInput(gone);
        // After the hand-off's own microtask, so this reads where it put focus.
        queueMicrotask(() => {
          left.to = document.activeElement;
        });
      };
    },
    // Stryker disable next-line ArrayDeclaration: equivalent; the hand-off's callback keeps one identity
    [handoff],
  );
  const reduced = useReducedMotion();
  useGlide(bar, reduced, gone);
  const given: readonly (Reaction | CatalogueReaction)[] = reactions ?? [];
  const base = (catalogue ? given.map((reaction) => fromCatalogue(reaction, catalogue)) : given) as readonly Reaction[];
  const settled = useOptimisticAction<readonly Reaction[]>(base, { describe: describeError });
  const shown = optimistic ? settled.value : base;
  // State rather than a ref, so it is drawn with the refused change undone, and moves focus on that draw alone.
  const [refused, setRefused] = useState<Gone | undefined>(undefined);
  useLayoutEffect(() => {
    if (refused && gone.current === refused) giveFocusBack(bar, refused);
  }, [refused]);
  const show = async (reaction: Partial<Reaction> & ReactionOption, slot: string, event: MouseEvent<HTMLElement>) => {
    const kept = await settled.run((list) => toggled(list, reaction, !reaction.mine), () => Promise.resolve(onReact!(reaction.key, event)));
    if (!kept && gone.current?.slot === slot) setRefused(gone.current);
  };
  const quickOptions = (quick ?? []).flatMap((option) =>
    typeof option !== "string" ? [option] : catalogue && catalogueIndex(catalogue).byId.has(option) ? [fromCatalogue({ key: option }, catalogue)] : [],
  );
  useAppearanceClassNameCheck(
    "ReactionBar",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; ReactionBar takes its colors from the theme`
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "ReactionBar",
    process.env.NODE_ENV !== "production"
      ? () => [
          reactions === undefined && ["reactions is missing", "<ReactionBar reactions={message.reactions} onReact={react}>"],
          onReactionClick !== undefined && ["onReactionClick is not a prop", "<ReactionBar onReact={(key) => react(key)}>"],
          items !== undefined && ["items is not a prop", "<ReactionBar reactions={message.reactions}>"],
          onAddReaction !== undefined && ["onAddReaction is not a prop", "<ReactionBar onMore={openPicker}>"],
          onMore === undefined && moreOpen !== undefined && ["moreOpen needs onMore, which opens the picker", "<ReactionBar onMore={openPicker} moreOpen={pickerOpen}>"],
          onReact === undefined && quick !== undefined && ["quick reactions need onReact, so they are hidden", "<ReactionBar quick={quick} onReact={react}>"],
          ...given
            .filter((reaction) => (catalogue ? !catalogueIndex(catalogue).byId.has(reaction.key) : true) && reaction.emoji === undefined)
            .map((reaction): DevWarning =>
              catalogue
                ? [`reaction "${reaction.key}" is not in the catalogue, so it shows as text`, `{ key: "${reaction.key}", count, emoji: <Fallback /> }`]
                : [`reaction "${reaction.key}" has no emoji; pass catalogue to draw it by id`, "<ReactionBar catalogue={catalogue} reactions={reactions}>"],
            ),
          !catalogue && quick?.some((option) => typeof option === "string") && ["quick reactions by id need catalogue, so they are hidden", '<ReactionBar catalogue={catalogue} quick={["like", "heart"]}>'],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  const reasonId = `${id}-reason`;
  const reasoned = disabledReason ? disabledReason : undefined;
  const offered = onReact ? quickOptions.filter((option) => !shown.some((reaction) => reaction.key === option.key)) : [];
  // A quick reaction keeps its place among the quick ones once it has a count, so pressing it moves nothing across its neighbours.
  const quickSlots = onReact ? quickOptions : [];
  const slots = [
    ...shown.filter((reaction) => !quickSlots.some((option) => option.key === reaction.key)),
    ...quickSlots.map((option) => shown.find((reaction) => reaction.key === option.key) ?? option),
  ];
  if (shown.length === 0 && offered.length === 0 && !onMore) return null;
  // With a reason the buttons are soft-disabled: aria-disabled, still focusable, so the tooltip and the description reach a keyboard.
  const softOff = reasoned ? ({ "aria-disabled": true, "data-disabled": "" } as const) : {};
  const buttons = (
    <>
      {/* One keyed list, counts then quick reactions: a quick reaction once chosen, or the last one
          taken back, keeps its button, so keyboard focus stays on it. */}
      {slots.map((entry, index) => {
        const reaction: Partial<Reaction> & ReactionOption = entry;
        const described = reaction.tooltip ? `${id}-${index}` : undefined;
        const counted = reaction.count !== undefined;
        const slot = `:${reaction.key}`;
        // A counted reaction that is not the reader's own looks the same soft, borderless pill as a
        // quick one: only the tint on `mine` sets a reaction apart, with an edge of its own under
        // forced colours (`soft`'s own contrast-more:[--ouro-bd:currentColor]).
        const look = reaction.mine ? ({ tone: "primary", variant: "soft" } as const) : ({ tone: "secondary", variant: "soft" } as const);
        // The emoji, then its name and count for screen readers, as siblings rather than fragments, so each draws no component of its own.
        const emoji = <span aria-hidden="true">{reaction.emoji}</span>;
        const name = <span data-slot="reaction-bar-label" className="sr-only">{counted ? `${reaction.label}, ` : reaction.label}</span>;
        const count = counted && <span data-slot="reaction-bar-count" className="[text-box:trim-both_cap_alphabetic]">{reaction.count}</span>;
        // Every pressable reaction has a tooltip, its name or who reacted, so a reaction keeps its button as one comes.
        return onReact ? (
          <Tooltip key={reaction.key} content={reasoned ?? reaction.tooltip ?? reaction.label}>
            <Badge
              ref={reactionRef}
              data-ouro-control="reaction-bar"
              data-ouro-part={counted ? "reaction" : "quick"}
              data-glide={slot}
              {...look}
              aria-pressed={reaction.mine === true}
              aria-describedby={[described, reasoned && reasonId].filter(Boolean).join(" ") || undefined}
              {...softOff}
              disabled={reasoned ? undefined : disabled}
              onClick={(event) => (reasoned ? undefined : optimistic ? void show(reaction, slot, event) : onReact(reaction.key, event))}
            >
              {emoji}
              {name}
              {count}
              {described && (
                <span id={described} hidden>
                  {reaction.tooltip}
                </span>
              )}
            </Badge>
          </Tooltip>
        ) : (
          <Badge key={reaction.key} data-glide={slot} {...look}>
            {emoji}
            {name}
            {count}
            {reaction.mine && <span data-slot="reaction-bar-mine" className="sr-only">, {mineLabel}</span>}
            {reaction.tooltip && <span data-slot="reaction-bar-tooltip" className="sr-only">, {reaction.tooltip}</span>}
          </Badge>
        );
      })}
      {onMore && (
        <Tooltip content={reasoned ?? moreLabel}>
          <Badge
            data-ouro-control="reaction-bar"
            data-ouro-part="more"
            data-glide="more"
            tone="secondary"
            variant="soft"
            icon={AddReactionIcon}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            aria-describedby={reasoned && reasonId}
            {...softOff}
            disabled={reasoned ? undefined : disabled}
            onClick={reasoned ? () => {} : onMore}
          >
            <span data-slot="reaction-bar-more-label" className="sr-only">{moreLabel}</span>
          </Badge>
        </Tooltip>
      )}
      {reasoned && (
        <span id={reasonId} hidden>
          {reasoned}
        </span>
      )}
    </>
  );
  return (
    <div
      data-slot="reaction-bar"
      {...rest}
      ref={mergedRef}
      role="group"
      aria-label={label}
      aria-busy={settled.pending || undefined}
      data-ouro="reaction-bar"
      data-ouro-pending={settled.pending ? "" : undefined}
      className={cn("flex min-w-0 flex-wrap items-center gap-1.5", className)}
    >
      {optimistic ? (
        <>
          {buttons}
          <span role="status" data-slot="reaction-bar-reason" className="text-foreground empty:hidden text-sm">
            {settled.reason}
          </span>
        </>
      ) : (
        buttons
      )}
    </div>
  );
}

/** A reaction that left while it had focus: its `data-glide` name, and what has had focus since (`undefined` until the hand-off has run). */
interface Gone {
  slot: string;
  to: Element | null | undefined;
}

/** Forgets a reaction that left with focus at the person's next press, key or input: they have gone on, so focus stays with them. */
function forgetOnInput(gone: RefObject<Gone | undefined>): void {
  const heard = new AbortController();
  const forget = () => {
    heard.abort();
    gone.current = undefined;
  };
  for (const type of ["keydown", "pointerdown", "click", "input"]) document.addEventListener(type, forget, { capture: true, signal: heard.signal });
}

/** Gives focus back to a reaction that left with it and is drawn again, if focus is still where the hand-off put it. */
function giveFocusBack(bar: RefObject<HTMLDivElement | null>, left: Gone): void {
  if (document.activeElement !== left.to) return;
  const back = [...(bar.current?.children ?? [])].find((item): item is HTMLElement => (item as HTMLElement).dataset.glide === left.slot);
  // The person may have scrolled on while the app was answering.
  back?.focus({ preventScroll: true });
}

/** The parts of a bar that glide. */
const glideItems = (bar: Element) => [...bar.querySelectorAll<HTMLElement>(":scope > [data-glide]")];

/** Ends the glides in `ours` still running on `items`. */
function endGlides(items: HTMLElement[], ours: WeakSet<Animation>): void {
  for (const item of items) for (const animation of item.getAnimations()) if (ours.has(animation)) animation.cancel();
}

/**
 * Eases the reaction buttons' boxes from their old size and place to their new ones when the bar changes. With
 * reduced motion the buttons take their new place at once, as they do while the keyboard has focus in the bar,
 * and a key that brings focus into the bar ends a glide still running: the focus ring stays on a button that is where it looks.
 */
function useGlide(bar: RefObject<HTMLDivElement | null>, reduced: boolean, gone: RefObject<Gone | undefined>): void {
  type Box = { left: number; top: number; width: number; part: string | undefined };
  const last = useRef(new Map<string, Box>());
  const ours = useRef(new WeakSet<Animation>());
  const drawn = useRef(false);
  const land = useCallback(
    (event: FocusEvent) => {
      if (lastPress() === "keyboard") endGlides(glideItems(event.currentTarget as Element), ours.current);
    },
    // Stryker disable next-line ArrayDeclaration: equivalent; any constant dependency list keeps one listener
    [],
  );
  const readBoxes = (items: HTMLElement[]) => new Map(items.map((item) => [item.dataset.glide!, { left: item.offsetLeft, top: item.offsetTop, width: Number.parseFloat(getComputedStyle(item).width), part: item.dataset.ouroPart }] as [string, Box]));
  useLayoutEffect(() => {
    const own = bar.current;
    if (!own) return;
    const items = glideItems(own);
    // The first draw reads no layout: the boxes are read after paint, and a change before then takes its place at once.
    if (!drawn.current) {
      const frame = requestAnimationFrame(() => {
        drawn.current = true;
        last.current = readBoxes(glideItems(own));
      });
      // Stryker disable next-line ArrowFunction: a frame left running reads the same boxes the cancelled one would have
      return () => cancelAnimationFrame(frame);
    }
    // A glide still running is put down first, so each box is read where the layout puts it; offset sizes ignore a press's scale.
    endGlides(items, ours.current);
    const { duration, easing } = glideTiming(getComputedStyle(own));
    const before = last.current;
    const next = readBoxes(items);
    last.current = next;
    // A focused reaction that left in this change hands its focus on once the change is drawn.
    const held = own.contains(document.activeElement) || (gone.current !== undefined && gone.current.to === undefined);
    if (reduced || (held && lastPress() === "keyboard")) return;
    // The same listener each time, so the bar keeps one.
    own.addEventListener("focusin", land);
    const run = (item: HTMLElement, frames: Keyframe[]) => ours.current.add(item.animate(frames, { duration, easing }));
    const staying = items.flatMap((item) => {
      const old = before.get(item.dataset.glide!);
      return old ? [{ item, old, now: next.get(item.dataset.glide!)! }] : [];
    });
    // Widths first, so the position read next is the one the glide starts from.
    for (const { item, old, now } of staying) {
      const frames = widthFrames(old.width, now.width);
      if (frames) run(item, frames);
    }
    for (const { item, old } of staying) {
      const frames = moveFrames(old.left - item.offsetLeft, old.top - item.offsetTop);
      if (frames) run(item, frames);
    }
  });
}

/** The reactions with the person's reaction to `reaction` made `mine` or not; a list that already says so comes back as it is, so a change stays right when the app updates its list first. */
function toggled(list: readonly Reaction[], reaction: Partial<Reaction> & ReactionOption, mine: boolean): readonly Reaction[] {
  const found = list.find((entry) => entry.key === reaction.key);
  if ((found?.mine ?? false) === mine) return list;
  if (!found) return [...list, { key: reaction.key, label: reaction.label, emoji: reaction.emoji, count: 1, mine: true }];
  const count = found.count + (found.mine ? -1 : 1);
  return list.flatMap((entry) => (entry.key !== reaction.key ? [entry] : count <= 0 ? [] : [{ ...entry, count, mine: !entry.mine }]));
}

/** A catalogue reaction as one with its own emoji: the catalogue's image and name, else the app's fallback or the id as a token. */
function fromCatalogue(reaction: Partial<CatalogueReaction | Reaction> & { key: string }, catalogue: EmojiCatalogue): Reaction {
  const found = catalogueIndex(catalogue).byId.get(reaction.key);
  return {
    ...(reaction as Reaction),
    label: reaction.label ?? found?.item.name ?? reaction.key,
    emoji: found ? <Emoji item={found.item} skinTone={found.tone} /> : (reaction.emoji ?? `:${reaction.key}:`),
  };
}

/** A smiling face with a plus: add a reaction. */
function AddReactionIcon(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M22 11v1a10 10 0 1 1-9-10" />
      <path d="M8 14s1.5 2 4 2 4-2 4-2" />
      <path d="M9 9h.01" />
      <path d="M15 9h.01" />
      <path d="M16 5h6" />
      <path d="M19 2v6" />
    </svg>
  );
}
