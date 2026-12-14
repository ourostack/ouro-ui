"use client";

import { Combobox as BaseCombobox } from "@base-ui/react/combobox";
import { Select as BaseSelect } from "@base-ui/react/select";
import { useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type JSX, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from "react";
import { Badge } from "@/registry/ouro/components/ouro/badge/badge";
import { Tooltip } from "@/registry/ouro/components/ouro/tooltip/tooltip";
import {
  chevronClass,
  effortsOf,
  emptyClass,
  footerClass,
  fitClasses,
  flattenModels,
  isModelGroup,
  listWidthClass,
  markClass,
  markedTextClass,
  markOf,
  matchesModel,
  optionClass,
  optionNameClass,
  optionNoteClass,
  popupWidthClass,
  searchClass,
  searchInputClass,
  triggerClass,
  type ModelPickerModel,
  type ModelPickerModels,
} from "@/registry/ouro/components/ouro/model-picker/model-picker-styles";
import {
  backdropClass,
  focusOptionFromPopup,
  groupLabelClass,
  itemClass,
  itemIndicatorClass,
  popupClass,
  positionerClass,
  sheetQuery,
  sheetTitleClass,
} from "@/registry/ouro/components/ouro/select/select-styles";
import { centerInput } from "@/registry/ouro/lib/ouro/input-center";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useDisabledReason, type DisabledReasonWiring } from "@/registry/ouro/lib/ouro/disabled-reason";
import { controlRef } from "@/registry/ouro/lib/ouro/control-ref";
import { floatingPositionMethod } from "@/registry/ouro/lib/ouro/floating";
import { holdPageAtPress } from "@/registry/ouro/lib/ouro/page-scroll-hold";
import { PortalScope, usePortalContainer } from "@/registry/ouro/lib/ouro/portal-container";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { TouchTarget } from "@/registry/ouro/lib/ouro/touch-target";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { useMediaQuery } from "@/registry/ouro/lib/ouro/use-media-query";

export type { ModelPickerEffort, ModelPickerGroup, ModelPickerModel, ModelPickerModels } from "@/registry/ouro/components/ouro/model-picker/model-picker-styles";

/** Props for {@link ModelPicker}. */
export interface ModelPickerProps {
  /**
   * What the picker chooses, read as the button's name and shown over the list on phones: `"Model"`.
   * Required: every control needs a name.
   * @claim "Required: every control needs a name" registry/ouro/components/ouro/model-picker/model-picker.test-d.ts verify:fileLine(registry/ouro/components/ouro/model-picker/model-picker.test-d.ts, /expectTypeOf<\{\smodels:\stypeof\smodels\s\}>\(\)\.not\.toExtend<ModelPickerProps>/)
   */
  label: string;
  /**
   * The models: `[{ value: "gpt-6", name: "GPT-6", badge: "1x" }]`, and groups as
   * `{ label: "Premium", models: [...] }`. A model takes a `description`, a `badge`, a `provider`
   * (`"OpenAI"`, drawn as a small round mark) and a
   * `disabledReason`, and `efforts` (with a `defaultEffort`) when it reasons at more than one effort.
   * Empty while the app is still loading them: pass `disabledReason` to say so.
   */
  models: ModelPickerModels;
  /** The chosen model's `value`, when you keep it. Pair it with `onValueChange`. */
  value?: string | null | undefined;
  /** The model chosen at first, when the picker keeps its own choice. */
  defaultValue?: string | null | undefined;
  /**
   * Called when the person chooses a model, with its `value` and the effort it will run at: the
   * effort chosen so far when the new model offers it, else the new model's `defaultEffort` (or
   * its first), or `null` for a model without `efforts`. Save both at once.
   */
  onValueChange?: ((value: string, effort: string | null) => void) | undefined;
  /**
   * The chosen effort's `value`, when you keep it. One the chosen model does not offer shows as
   * the model's `defaultEffort`. Pair it with `onEffortChange`, and save the effort `onValueChange` gives too.
   */
  effort?: string | null | undefined;
  /** Called with the effort's `value` when the person chooses one from the effort button. */
  onEffortChange?: ((effort: string) => void) | undefined;
  /** The effort button's name, read aloud and shown over its list on phones. @default "Reasoning effort" */
  effortLabel?: string | undefined;
  /**
   * The search's prompt and name, at the top of the model list. Translate it with your app. A name
   * with the label's word in it, such as `"Search models"` beside a `"Model"` label, is also found by
   * `getByRole("combobox", { name: "Model" })` while the list is open, as that matches part of a name.
   * @default "Search"
   * @claim "is also found by" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker search > leaves the button the only combobox its label finds while the list is open)
   */
  searchPlaceholder?: string | undefined;
  /**
   * The number of models (in every group, those that can't be chosen too) from which the list has a search at its
   * top. A shorter list is quicker to scan than to search, as a menu takes typing only once it is long; without the
   * search, typing a name's first letters still moves to it. `0` always shows it, `Infinity` never.
   * @default 8
   * @claim "from which the list has a search at its" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker search > shows the search from eight models, counting every group and the models that can't be chosen)
   * @claim "without the search, typing a name's first letters still moves to it" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > chooses from a short list with the keyboard: arrows, a name's first letter, Enter, and Escape)
   * @claim "always shows it, `Infinity` never" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker search > shows the search from the searchFrom it is given, and never with Infinity)
   */
  searchFrom?: number | undefined;
  /** The line the model list shows when the search matches nothing. Translate it with your app. @default "No models match" */
  emptyLabel?: string | undefined;
  /**
   * One more fact about the chosen model for the model list's foot, such as how much of its context window the
   * conversation fills (`"~12k of ~200k tokens, estimated"`). It is read-only text under the rows, outside the scrolling
   * list, so keys and presses go on to the rows as before. Only the model list shows it.
   */
  footer?: ReactNode | undefined;
  /** Turns the picker off, as while a reply is streaming. */
  disabled?: boolean | undefined;
  /**
   * Why the picker can't be used now, such as before the models load: `"Models appear once you're
   * signed in"`. Passing a reason turns it off as `disabled` does, but the button stays in the Tab
   * order, opening it does nothing, and the reason shows as its tooltip on hover and focus and is
   * read as its description. `undefined` leaves it on and keeps its place.
   */
  disabledReason?: string | undefined;
  /** Layout only: margins, grid placement (`me-auto`). Appearance classes warn in development. */
  className?: string | undefined;
  /** The model button. */
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. The list is `models`: `<ModelPicker models={[{ value: "gpt-6", name: "GPT-6" }]} />`. */
  options?: { 'Use models={[{ value: "gpt-6", name: "GPT-6" }]}': never };
  /** Not a prop. The list is `models`: `<ModelPicker models={[{ value: "gpt-6", name: "GPT-6" }]} />`. */
  items?: { 'Use models={[{ value: "gpt-6", name: "GPT-6" }]}': never };
  /** Not a prop. The chosen model is `value`: `<ModelPicker value={model} onValueChange={setModel} />`. */
  model?: { 'Use value={model} onValueChange={setModel}': never };
  /** Not a prop. The chosen model is `value`: `<ModelPicker value={model} onValueChange={setModel} />`. */
  selected?: { 'Use value={model} onValueChange={setModel}': never };
  /** Not a prop. ModelPicker calls `onValueChange` with the model's value: `onValueChange={(value) => setModel(value)}`. */
  onChange?: { 'Use onValueChange={(value) => setModel(value)}': never };
  /** Not a prop. The search shows from `searchFrom` models: `<ModelPicker searchFrom={0} />` shows it whatever the length. */
  searchable?: { 'Use searchFrom={0} to always search, or searchFrom={Infinity} to never': never };
  /** Not a prop. The search shows from `searchFrom` models: `<ModelPicker searchFrom={0} />` shows it whatever the length. */
  showSearch?: { 'Use searchFrom={0} to always search, or searchFrom={Infinity} to never': never };
  /** Not a prop. The effort is `effort`, from the chosen model's `efforts`: `<ModelPicker effort={effort} onEffortChange={setEffort} />`. */
  reasoningEffort?: { 'Use effort={effort} onEffortChange={setEffort}': never };
}

/** How a list hands focus back as it closes. */
interface ReturnTo {
  onFocus: (related: EventTarget | null) => void;
  finalFocus: () => HTMLElement | true;
}

/** Where a list hands focus as it closes: the Composer's text it was opened from, or its own button. */
function useReturnToText(): [RefObject<HTMLSpanElement | null>, ReturnTo] {
  // Stryker disable next-line BooleanLiteral: the button takes focus, which sets this, before its list can open or close.
  const fromText = useRef(false);
  const root = useRef<HTMLSpanElement>(null);
  const returnTo = useMemo<ReturnTo>(
    () => {
      // Stryker disable next-line OptionalChaining: the root is mounted before a focus or a close calls this.
      const text = () => root.current?.closest('[data-ouro="composer"]')?.querySelector<HTMLElement>("textarea, [data-ouro-composer-editor]") ?? null;
      return {
        // Where focus came from as the button took it, by a press or a key. Outside a Composer there is no text, so it is the button.
        onFocus: (related) => {
          fromText.current = related === text();
        },
        finalFocus: () => (fromText.current ? (text() ?? true) : true),
      };
    },
    // Stryker disable next-line ArrayDeclaration: the handlers read refs, so no value ever needs them remade.
    [],
  );
  return [root, returnTo];
}

/**
 * Letters typed on a closed list's button before Base UI can match them, held and then typed again. Base UI readies a closed
 * list's labels for typeahead one timer turn after its button takes focus, and drops a letter that comes sooner
 * (mui/base-ui#6479): a Tab and a letter queued behind a busy page can. Held letters are typed again two turns after the
 * focus, after Base UI's own whichever ran first; a blur drops them. Keys that aren't a character, such as the arrows,
 * and keys with a modifier pass at once.
 *
 * @claim "Held letters are typed again two turns after the focus" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > picks from a first letter typed as the closed button of %s takes focus, which Base UI alone would drop)
 * @claim "Held letters are typed again two turns after the focus" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > drops a letter held for the closed button when focus leaves it first)
 */
function useEarlyLetters() {
  const held = useRef<string[] | null>(null);
  return useMemo(
    () => ({
      onFocusCapture: (event: FocusEvent<HTMLElement>) => {
        const button = event.currentTarget;
        // Stryker disable next-line ArrayDeclaration: a key of more than one character is no letter, so Base UI's typeahead ignores it when typed again.
        const letters: string[] = [];
        held.current = letters;
        setTimeout(() =>
          setTimeout(() => {
            if (held.current !== letters) return;
            held.current = null;
            // Stryker disable next-line BooleanLiteral: Base UI's typeahead reads the key alone, so whether the event can be cancelled changes nothing.
            for (const key of letters) button.dispatchEvent(new globalThis.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
          }),
        );
      },
      onBlurCapture: () => {
        held.current = null;
      },
      onKeyDownCapture: (event: KeyboardEvent<HTMLElement>) => {
        // Stryker disable next-line ConditionalExpression: a key that isn't a character, held, is typed again two timer turns later and does what it would have done, so only its few milliseconds' delay tells the two apart.
        if (!held.current || event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        event.stopPropagation();
        held.current.push(event.key);
      },
    }),
    // Stryker disable next-line ArrayDeclaration: the handlers read a ref, so no value ever needs them remade.
    [],
  );
}

interface Row {
  value: string;
  name: string;
  note?: string | undefined;
  badge?: string | undefined;
  off?: boolean | undefined;
  provider?: string | undefined;
  mark?: ReactNode;
}

const markInput = controlRef("model-picker", "hidden-input");

/** A chevron pointing down, in the muted text color. */
function ChevronIcon(): JSX.Element {
  return (
    <svg data-slot="model-picker-icon" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={chevronClass}>
      <path d="M4.5 6.5 8 10l3.5-3.5" />
    </svg>
  );
}

/** A check mark, in the text color. */
function CheckIcon(): JSX.Element {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 8.5l3.5 3.5L13 4.5" />
    </svg>
  );
}

/** Invisible buttons with these texts (null for the meter), as wide as the picker's buttons draw them. */
function CopyButtons({ texts }: { texts: Array<string | null> }): JSX.Element {
  return (
    <>
      {texts.map((text, index) => (
        <span key={index} data-slot="model-picker-sizer-button" className={fitClasses.copyButton}>
          {text === null ? <span data-slot="model-picker-sizer-icon" className={fitClasses.copyIcon} /> : <span data-slot="model-picker-sizer-name" data-short={text} className={fitClasses.short} />}
          <span data-slot="model-picker-sizer-icon" className={fitClasses.copyIcon} />
        </span>
      ))}
    </>
  );
}

/** The steps the buttons take, as `fitClasses` describes them: a row a step, its room holding the next step's row. */
function FitSteps({ steps, children, depth = 0 }: { steps: Array<Array<string | null>>; children: ReactNode; depth?: number }): JSX.Element {
  if (depth === steps.length) {
    return (
      <span data-slot="model-picker-fit-buttons" className={fitClasses.buttons} style={{ justifyContent: "var(--ouro-model-picker-align, flex-start)" }}>
        {children}
      </span>
    );
  }
  return (
    <span data-slot="model-picker-fit" className={fitClasses.row} style={{ flexDirection: "var(--ouro-model-picker-flow, row)" as "row" }}>
      <span data-slot="model-picker-fit-room" className={fitClasses.room[depth]}>
        <FitSteps steps={steps} depth={depth + 1}>
          {children}
        </FitSteps>
      </span>
      <span data-slot="model-picker-sizer-copy" aria-hidden="true" inert className={fitClasses.copy}>
        <CopyButtons texts={steps[depth]!} />
      </span>
    </span>
  );
}

/**
 * The effort as a small meter, for a button too narrow for its word: one bar per effort the model offers (up to five),
 * filled up to the chosen one.
 * @claim "one bar per effort the model offers (up to five)" registry/ouro/components/ouro/model-picker/model-picker.tsx verify:fileLine(registry/ouro/components/ouro/model-picker/model-picker.tsx, /const bars = Math\.min\(Math\.max\(count, 2\), 5\);/) verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > draws the effort as a meter filled to the chosen effort, one bar per effort, while screen readers hear its name)
 */
function EffortMeter({ level, count }: { level: number; count: number }): JSX.Element {
  const bars = Math.min(Math.max(count, 2), 5);
  const filled = Math.min(level + 1, bars);
  const width = 2;
  const step = (16 - width) / (bars - 1);
  return (
    <svg data-slot="model-picker-meter" data-level={filled} data-bars={bars} aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className={fitClasses.effort.meter}>
      {Array.from({ length: bars }, (_, bar) => {
        const height = 5 + (bar * 9) / (bars - 1);
        return <rect key={bar} x={bar * step} y={14.5 - height} width={width} height={height} rx="1" opacity={bar < filled ? 1 : 0.3} />;
      })}
    </svg>
  );
}

/** A magnifying glass before the search, drawn as the chevron is. */
function SearchIcon(): JSX.Element {
  return (
    <svg data-slot="model-picker-search-icon" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className={chevronClass}>
      <circle cx="7" cy="7" r="4.5" />
      <path d="m10.5 10.5 3 3" />
    </svg>
  );
}

/** A phone's sheet heading: the label, so the person sees what they are choosing. */
const sheetTitle = (label: string) => (
  <div data-slot="model-picker-title" aria-hidden="true" className={sheetTitleClass}>
    {label}
  </div>
);

/** How a list shows: as a bottom sheet on phones (below sm, with a coarse pointer), as Select's does, and in a portal that holds the page. */
function useListShell() {
  // Stryker disable next-line BooleanLiteral: only a server render reads this default, and the list renders only open, after hydration.
  const sheet = useMediaQuery(sheetQuery, false);
  return { sheet, presentation: sheet ? "sheet" : undefined, portal: usePortalContainer("ModelPicker", true) };
}

/** What a row shows beside its check: its mark, its name (after its provider, for screen readers) and badge, and its line. */
function rowText(entry: Row, name: ReactNode): JSX.Element {
  const mark = entry.mark ?? (entry.provider && markOf(entry.provider));
  return (
    <span data-slot="model-picker-text" className={cn("col-start-2 min-w-0", !!mark && markedTextClass)}>
      {mark && (
        <span data-slot="model-picker-mark" data-provider={entry.provider} aria-hidden="true" className={markClass}>
          {mark}
        </span>
      )}
      <span data-slot="model-picker-heading" className="flex min-w-0 items-center gap-2">
        {entry.provider && <span data-slot="model-picker-provider" className="sr-only">{`${entry.provider}, `}</span>}
        {name}
        {entry.badge && <Badge variant="outline">{entry.badge}</Badge>}
      </span>
      {entry.note && <span data-slot="model-picker-description" className={cn(optionNoteClass, !!mark && "col-start-2")}>{entry.note}</span>}
    </span>
  );
}

/** A model's row in the list: its line is the reason it is off, else its description. */
const modelRow = (model: ModelPickerModel): Row => ({
  value: model.value,
  name: model.name,
  note: model.disabledReason ?? model.description,
  badge: model.badge,
  off: model.disabledReason !== undefined,
  provider: model.provider,
  mark: model.mark,
});

/** A list's rows under their headings: a model outside a group is a group without a heading. */
type Groups = ReadonlyArray<{ key?: string | undefined; label?: string | undefined; rows: readonly Row[] }>;

/** The models a search matches, under their headings; a heading left empty hides. */
const groupRows = (models: ModelPickerModels, query: string): Groups =>
  models
    .map((entry, index) => {
      const { label: heading, models: list } = isModelGroup(entry) ? entry : { label: undefined, models: [entry] };
      return { key: `${index}:${heading}`, label: heading, rows: list.filter((model) => matchesModel(model, query)).map(modelRow) };
    })
    .filter((group) => group.rows.length > 0);

/** The app's footer line under a list, drawn only when there is something to say. */
const footerOf = (footer: ReactNode) =>
  footer === undefined || footer === null || footer === false || footer === "" ? null : (
    <div data-slot="model-picker-footer" className={footerClass}>
      {footer}
    </div>
  );

interface ModelListProps {
  label: string;
  models: ModelPickerModels;
  value: string | null;
  onValueChange: (value: string) => void;
  disabled: boolean;
  reason: DisabledReasonWiring;
  /** What the button shows. */
  shown: ReactNode;
  searchPlaceholder: string;
  emptyLabel: string;
  footer?: ReactNode;
  triggerRef?: Ref<HTMLDivElement> | undefined;
  returnTo: ReturnTo;
}

/** The model button and its list, with the search at the top. */
function ModelList({ label, models, value, onValueChange, disabled, reason, shown, searchPlaceholder, emptyLabel, footer, triggerRef, returnTo }: ModelListProps): JSX.Element {
  const { sheet, presentation, portal } = useListShell();
  const earlyLetters = useEarlyLetters();
  const [query, setQuery] = useState("");
  const popupRef = useRef<HTMLDivElement>(null);
  // Whether the list has finished opening. The second press of a double click lands while it opens, and keeps it open.
  const opened = useRef(false);
  // The rows the search matches, and their values in list order.
  const [groups, matched] = useMemo(() => {
    const found = groupRows(models, query);
    return [found, found.flatMap((group) => group.rows.map((entry) => entry.value))] as const;
  }, [models, query]);
  const row = (entry: Row) => (
    <BaseCombobox.Item
      key={entry.value}
      data-slot="model-picker-option"
      value={entry.value}
      disabled={entry.off}
      data-ouro-control="model-picker"
      data-ouro-part="option"
      className={cn(itemClass, optionClass)}
    >
      <BaseCombobox.ItemIndicator data-slot="model-picker-check" className={cn(itemIndicatorClass, "h-5")}>
        <CheckIcon />
      </BaseCombobox.ItemIndicator>
      {rowText(entry, <span data-slot="model-picker-name" className={optionNameClass}>{entry.name}</span>)}
    </BaseCombobox.Item>
  );
  const trigger = (
    <BaseCombobox.Trigger
      render={<div />}
      nativeButton={false}
      // Base UI types the trigger as a button; rendered as a div (as Select's is, for VoiceOver), it is one.
      ref={triggerRef as Ref<HTMLButtonElement> | undefined}
      data-slot="model-picker-trigger"
      data-ouro-control="model-picker"
      data-ouro-part="trigger"
      aria-label={label}
      aria-describedby={reason.describedBy}
      className={triggerClass}
      {...holdPageAtPress.listButton}
      {...earlyLetters}
      onFocus={(event) => returnTo.onFocus(event.relatedTarget)}
    >
      <TouchTarget />
      {shown}
      <ChevronIcon />
    </BaseCombobox.Trigger>
  );
  return (
    <BaseCombobox.Root<string>
      // The rows as they are: the search above filters them.
      items={matched}
      filter={null}
      // Names, so typing on the closed button finds a model by its name, as in Select.
      itemToStringLabel={(next) => flattenModels(models).find((model) => model.value === next)!.name}
      value={value}
      onValueChange={(next) => {
        // Stryker disable next-line ConditionalExpression: a single pick with no clear button never clears, so Base UI never passes null here.
        /* istanbul ignore else @preserve -- a single pick with no clear button never clears, so Base UI never passes null here */
        if (next !== null) onValueChange(next);
      }}
      inputValue={query}
      onInputValueChange={setQuery}
      // Typing highlights the first match, so Enter picks it.
      autoHighlight
      // Off with a reason, it takes no press or key, so it opens nothing and typing on it chooses nothing; it still takes focus.
      disabled={disabled || reason.off}
      onOpenChange={(next, details) => {
        if (!next && details.reason === "trigger-press" && !opened.current) details.cancel();
      }}
      onOpenChangeComplete={(next) => void (opened.current = next)}
      inputRef={markInput}
    >
      {reason.wrapped ? <Tooltip content={reason.reason}>{trigger}</Tooltip> : trigger}
      {reason.note}
      {/* Above a Dialog's or Sheet's layers, as Select's list is. */}
      <BaseCombobox.Portal data-slot="model-picker-portal" {...portal} data-ouro="model-picker-portal" className="relative isolate z-[calc(var(--ouro-layer)+1000)]">
        <PortalScope>
          {sheet && <BaseCombobox.Backdrop data-slot="model-picker-backdrop" className={backdropClass} />}
          <BaseCombobox.Positioner
            data-slot="model-picker-positioner"
            className={positionerClass}
            positionMethod={floatingPositionMethod}
            side="top"
            align="start"
            sideOffset={6}
            collisionPadding={8}
            data-ouro-presentation={presentation}
          >
            {/* Base UI focuses the search on a fine pointer, and the sheet itself on a touch, so the keyboard stays down until the search is tapped. */}
            <BaseCombobox.Popup
              ref={popupRef}
              data-slot="model-picker-content"
              data-ouro="model-picker-popup"
              data-ouro-presentation={presentation}
              aria-label={label}
              className={cn(popupClass, !sheet && listWidthClass)}
              finalFocus={returnTo.finalFocus}
            >
              {sheet && sheetTitle(label)}
              <div data-slot="model-picker-search" className={searchClass}>
                <SearchIcon />
                <BaseCombobox.Input
                  ref={centerInput}
                  data-slot="model-picker-input"
                  data-ouro-control="model-picker"
                  data-ouro-part="search"
                  aria-label={searchPlaceholder}
                  placeholder={searchPlaceholder}
                  className={searchInputClass}
                  // The list keeps the size it opened at as typing filters it, so the search stays where it is. The search
                  // sits in the list, so the list is there for each keystroke.
                  onInput={() => {
                    const popup = popupRef.current!;
                    popup.style.minHeight ||= getComputedStyle(popup).height;
                  }}
                />
              </div>
              <BaseCombobox.Empty data-slot="model-picker-empty" className={emptyClass}>
                {emptyLabel}
              </BaseCombobox.Empty>
              <BaseCombobox.List data-slot="model-picker-list" className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-0 border-t border-solid border-border">
                {groups.map((group) =>
                  group.label === undefined ? (
                    group.rows.map(row)
                  ) : (
                    <BaseCombobox.Group key={group.key} data-slot="model-picker-group" className="block py-0.5">
                      <BaseCombobox.GroupLabel data-slot="model-picker-label" className={groupLabelClass}>
                        {group.label}
                      </BaseCombobox.GroupLabel>
                      {group.rows.map(row)}
                    </BaseCombobox.Group>
                  ),
                )}
              </BaseCombobox.List>
              {footerOf(footer)}
            </BaseCombobox.Popup>
          </BaseCombobox.Positioner>
        </PortalScope>
      </BaseCombobox.Portal>
    </BaseCombobox.Root>
  );
}

interface SelectListProps {
  /** Which button: the model's (a list short enough to skip the search) or the effort's. */
  part: "trigger" | "effort";
  label: string;
  value: string | null;
  onValueChange: (value: string) => void;
  disabled: boolean;
  /** The reason wiring, for the model button only. */
  reason?: DisabledReasonWiring | undefined;
  groups: Groups;
  /** What the button shows. */
  shown: ReactNode;
  /** The model button's footer; only the model list shows it. */
  footer?: ReactNode;
  triggerRef?: Ref<HTMLDivElement> | undefined;
  returnTo: ReturnTo;
}

/**
 * A button and a list without a search, a Select: the effort's, and the models' while there are too few to search. Arrow
 * keys, a name's first letters, Enter and Escape work as in Select.
 */
function SelectList({ part, label, value, onValueChange, disabled, reason, groups, shown, footer, triggerRef, returnTo }: SelectListProps): JSX.Element {
  const { sheet, presentation, portal } = useListShell();
  const earlyLetters = useEarlyLetters();
  const row = (entry: Row) => (
    <BaseSelect.Item
      key={entry.value}
      data-slot="model-picker-option"
      value={entry.value}
      label={entry.name}
      disabled={entry.off}
      data-ouro-control="model-picker"
      data-ouro-part={part === "trigger" ? "option" : "effort-option"}
      className={cn(itemClass, optionClass)}
    >
      <BaseSelect.ItemIndicator data-slot="model-picker-check" className={cn(itemIndicatorClass, "h-5")}>
        <CheckIcon />
      </BaseSelect.ItemIndicator>
      {rowText(entry, <BaseSelect.ItemText data-slot="model-picker-name" className={optionNameClass}>{entry.name}</BaseSelect.ItemText>)}
    </BaseSelect.Item>
  );
  const trigger = (
    <BaseSelect.Trigger
      render={<div />}
      nativeButton={false}
      // Base UI types the trigger as a button; rendered as a div (as Select's is, for VoiceOver), it is one.
      ref={triggerRef as Ref<HTMLButtonElement> | undefined}
      data-slot={part === "trigger" ? "model-picker-trigger" : "model-picker-effort"}
      data-ouro-control="model-picker"
      data-ouro-part={part === "trigger" ? "trigger" : "effort"}
      aria-label={label}
      aria-describedby={reason?.describedBy}
      {...(reason?.off ? { "aria-disabled": true, "data-disabled": "" } : {})}
      className={triggerClass}
      {...holdPageAtPress.listButton}
      {...earlyLetters}
      onFocus={(event) => returnTo.onFocus(event.relatedTarget)}
    >
      <TouchTarget />
      {shown}
      <ChevronIcon />
    </BaseSelect.Trigger>
  );
  return (
    <BaseSelect.Root<string, false>
      value={value}
      onValueChange={(next) => {
        // Off with a reason, typing on the button (which Select takes as a choice) chooses nothing.
        if (reason?.off) return;
        // Stryker disable next-line ConditionalExpression: a Select of one value never clears it, so Base UI never passes null here.
        /* istanbul ignore else @preserve -- a Select of one value never clears it, so Base UI never passes null here */
        if (next !== null) onValueChange(next);
      }}
      // Off with a reason, Select's button would leave the Tab order, so it stays on and opens nothing.
      disabled={reason?.off ? false : disabled}
      onOpenChange={(_open, details) => {
        if (reason?.off) details.cancel();
      }}
      inputRef={markInput}
    >
      {reason?.wrapped ? <Tooltip content={reason.reason}>{trigger}</Tooltip> : trigger}
      {reason?.note}
      {/* Above a Dialog's or Sheet's layers, as Select's list is. */}
      <BaseSelect.Portal data-slot="model-picker-portal" {...portal} data-ouro="model-picker-portal" className="relative isolate z-[calc(var(--ouro-layer)+1000)]">
        <PortalScope>
          {sheet && <BaseSelect.Backdrop data-slot="model-picker-backdrop" className={backdropClass} />}
          <BaseSelect.Positioner
            data-slot="model-picker-positioner"
            className={positionerClass}
            positionMethod={floatingPositionMethod}
            side="top"
            align="start"
            sideOffset={6}
            collisionPadding={8}
            alignItemWithTrigger={false}
            data-ouro-presentation={presentation}
          >
            <BaseSelect.Popup
              data-slot="model-picker-content"
              data-ouro="model-picker-popup"
              data-ouro-presentation={presentation}
              className={cn(popupClass, !sheet && popupWidthClass)}
              onFocus={focusOptionFromPopup}
              finalFocus={returnTo.finalFocus}
            >
              {sheet && sheetTitle(label)}
              <BaseSelect.List data-slot="model-picker-list" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {groups.map((group) =>
                  group.label === undefined ? (
                    group.rows.map(row)
                  ) : (
                    <BaseSelect.Group key={group.key} data-slot="model-picker-group" className="block py-0.5">
                      <BaseSelect.GroupLabel data-slot="model-picker-label" className={groupLabelClass}>
                        {group.label}
                      </BaseSelect.GroupLabel>
                      {group.rows.map(row)}
                    </BaseSelect.Group>
                  ),
                )}
              </BaseSelect.List>
              {footerOf(footer)}
            </BaseSelect.Popup>
          </BaseSelect.Positioner>
        </PortalScope>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}

/** The effort a model runs at until the person picks one: its `defaultEffort` when it offers it, else its first. */
const defaultEffortOf = (model: ModelPickerModel | undefined) => {
  const efforts = effortsOf(model);
  // Stryker disable next-line OptionalChaining: with no model there are no efforts, so find never calls this.
  return efforts.find((entry) => entry.value === model?.defaultEffort) ?? efforts[0];
};


/**
 * The model an agent's reply will come from, in the actions row of a `Composer`: a quiet button
 * with the chosen model's name that opens the list of models, each with its name, an optional
 * line on what it is good for, an optional badge (a cost multiplier such as `"0.33x"`, or
 * `"Preview"`) and an optional `provider`, drawn as a small round mark with its first letter,
 * under optional headings. A model that can't be chosen now says why on its row.
 * When the chosen model offers `efforts`, a second button beside it shows and changes the
 * reasoning effort, which starts at the model's `defaultEffort`. Before the models load, pass
 * `disabledReason`: the button says its label, stays focusable and says why it is off.
 *
 * The list opens above the button, as a Composer sits at the bottom of a chat. A long list (from
 * `searchFrom` models, eight by default) has a search at its top. Typing filters the models by name,
 * provider and description, ignoring case and accents; a heading with no model left hides, and a line
 * says when none match. The arrow keys move through the models from the search, Enter picks and
 * Escape closes. A double click on the button leaves the list open, as its second press lands while
 * the list is still opening. A shorter list has no search: the arrow keys, a name's first letters,
 * Enter and Escape work as in `Select`. On a phone the list is a bottom sheet, with the search at its
 * top when it has one, and the keyboard stays down until the search is tapped.
 * Opened from the Composer's text, the list gives focus back to the text when it closes, with the
 * caret where it was, so the person goes on writing; opened otherwise, focus goes back to the button.
 *
 * The buttons fit the room the picker has, with no word cut short: as it narrows, the model button shows the model's
 * `shortName`, then the effort button shows the effort's one word, then a small meter of the effort. Screen readers
 * hear the whole name and effort at every width. The picker fills the slot it sits in (`flex-1` in a row, or the width
 * of a block), with its buttons at the start, and chooses their forms with container queries on its own width. In a
 * Composer's `actions` it shares the text's row, with its buttons at the end beside the send button, stepping down in
 * the room the text leaves, and the actions go under the text only when even its smallest form can't fit there, as
 * they did before it could step down.
 *
 * Use `Select` instead to choose a value in a form, with a label above it, and `Combobox` to search
 * something other than models, or to search on your server.
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/model-picker
 * @claim "The model an agent's reply will come from" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > lists the models under their headings, each with its line and badge, and checks the chosen one)
 * @claim "A model that can't be chosen now says why on its row" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > shows why a model is off on its row, which can't be chosen)
 * @claim "a second button beside it shows and changes the reasoning effort" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > shows the reasoning effort of a model that has efforts, as a second button that changes it)
 * @claim "The buttons fit the room the picker has, with no word cut short" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > keeps every word of %s whole from 180 to 600 px, reading the same at every width)
 * @claim "as it narrows, the model button shows the model's" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > steps down through its forms as it narrows, and shows each at the widths it fits)
 * @claim "Screen readers hear the whole name and effort at every width" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > keeps every word of %s whole from 180 to 600 px, reading the same at every width)
 * @claim "The picker fills the slot it sits in" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > fills the slot it sits in, with its buttons at the start)
 * @claim "In a Composer's `actions` it shares the text's row" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > shares a Composer's row with the text, stepping down there, and wraps under it only when its smallest form can't fit)
 * @claim "as they did before it could step down" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > keeps a Composer with a ModelPicker as tall as before at %i px, with draft %j)
 * @claim "The list opens above the button" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > opens its list above the button, as a composer sits at the bottom of a chat)
 * @claim "On a phone the list is a bottom sheet" registry/ouro/components/ouro/model-picker/model-picker.touch.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.touch.test.tsx::opens as a bottom sheet headed by its label, with 44px rows, and a tap chooses and closes)
 * @claim "an optional `provider`, drawn as a small round mark with its first letter" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker marks > marks each model with its provider's letter, hidden from screen readers, and reads the provider with the row)
 * @claim "Typing filters the models by name, provider and description" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker search > finds models by each word of their name, provider or description, ignoring case and accents) verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker search > hides a heading with no match left, and says when nothing matches)
 * @claim "has a search at its top" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker search > puts focus in the search as the list opens, and starts it empty each time)
 * @claim "the keyboard stays down until the search is tapped" registry/ouro/components/ouro/model-picker/model-picker.touch.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.touch.test.tsx::puts the search at the top of the sheet, 44px tall with 16px text, and leaves the keyboard down until it is tapped)
 * @claim "A double click on the button leaves the list open" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > stays open for the second press of a double click, which lands while the list opens, and Escape still closes it) verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > closes at a press of its button once the list has opened)
 * @claim "A shorter list has no search" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > chooses from a short list with the keyboard: arrows, a name's first letter, Enter, and Escape) verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker search > shows the search from eight models, counting every group and the models that can't be chosen)
 * @claim "eight by default" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker search > shows the search from eight models, counting every group and the models that can't be chosen)
 * @claim "The arrow keys move through the models from the search" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > chooses with the keyboard: an arrow opens the list, typing searches, the arrows move and Enter picks) verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > gives focus back to its button when Escape closes a list opened from the button)
 * @claim "the list gives focus back to the text when it closes, with the caret where it was" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > puts focus back in the Composer's text, caret where it was, after a pick from %s made from the text)
 * @claim "which starts at the model's `defaultEffort`" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > gives onValueChange the effort the new model runs at: the one chosen when it offers it, else its default, else its first)
 * @claim "Before the models load, pass `disabledReason`" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > says why it is off before the models load: focusable, described by the reason, opening nothing)
 * @claim "opened otherwise, focus goes back to the button" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > keeps focus on its button when it was opened from the button itself, in a Composer too)
 *
 * @example
 * <Composer
 *   label="Ask your agent"
 *   onSend={send}
 *   actions={
 *     <ModelPicker
 *       label="Model"
 *       value={model}
 *       effort={effort}
 *       onValueChange={(next, nextEffort) => save(next, nextEffort)}
 *       onEffortChange={(nextEffort) => save(model, nextEffort)}
 *       models={[
 *         { label: "Standard", models: [{ value: "gpt-6-mini", name: "GPT-6 mini", badge: "0x" }] },
 *         { label: "Premium", models: [{ value: "claude-sonnet-5", name: "Claude Sonnet 5", badge: "1x", efforts: ["low", "medium", "high"], defaultEffort: "medium" }] },
 *       ]}
 *     />
 *   }
 * />
 * <ModelPicker label="Model" models={[]} disabledReason="Models appear once you're signed in" />
 */
export function ModelPicker(props: ModelPickerProps): JSX.Element {
  const {
    label,
    models,
    value,
    defaultValue,
    onValueChange,
    effort,
    onEffortChange,
    effortLabel = "Reasoning effort",
    searchPlaceholder = "Search",
    emptyLabel = "No models match",
    searchFrom = 8,
    footer,
    disabled = false,
    className,
    ref,
    // Guard props (hint types), never passed on.
    options,
    items,
    model: modelGuess,
    selected,
    onChange,
    reasoningEffort,
    searchable,
    showSearch,
  } = props;
  const [ownValue, setOwnValue] = useState<string | null>(defaultValue ?? null);
  const [ownEffort, setOwnEffort] = useState<string | null>(null);
  const chosenValue = value !== undefined ? value : ownValue;
  const chosenEffort = effort !== undefined ? effort : ownEffort;
  const all = flattenModels(models);
  const chosen = all.find((model) => model.value === chosenValue);
  const efforts = useMemo(() => effortsOf(chosen), [chosen]);
  const effortShown = efforts.find((entry) => entry.value === chosenEffort) ?? defaultEffortOf(chosen);
  const reason = useDisabledReason(props);
  const [rootRef, returnTo] = useReturnToText();
  const short = chosen?.shortName !== undefined && chosen.shortName !== chosen.name ? chosen.shortName : undefined;
  const name = chosen?.name ?? label;
  // The steps the buttons take as the picker narrows, each as the texts of its buttons (null for the meter), and the least.
  const steps: Array<Array<string | null>> = effortShown
    ? [
        [name, effortShown.name],
        [short ?? name, effortShown.name],
        [short ?? name, effortShown.shortName],
      ]
    : // As many steps either way, so the buttons keep their place in the tree, and focus, as a model's efforts come and go.
      // Stryker disable next-line ArrayDeclaration: without an effort only the first step's width is read; the others keep the tree's depth.
      [[name], [name], [name]];
  const least = effortShown ? [short ?? name, null] : [short ?? name];

  useAppearanceClassNameCheck(
    "ModelPicker",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; ModelPicker sets its own look from the theme`
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "ModelPicker",
    process.env.NODE_ENV !== "production"
      ? () => [
          options !== undefined && ["options is not a prop", '<ModelPicker models={[{ value: "gpt-6", name: "GPT-6" }]} />'],
          items !== undefined && ["items is not a prop", '<ModelPicker models={[{ value: "gpt-6", name: "GPT-6" }]} />'],
          modelGuess !== undefined && ["model is not a prop; the chosen model is value", "<ModelPicker value={model} onValueChange={setModel} />"],
          selected !== undefined && ["selected is not a prop; the chosen model is value", "<ModelPicker value={model} onValueChange={setModel} />"],
          onChange !== undefined && ["onChange is not a prop; ModelPicker calls onValueChange with the model's value", "<ModelPicker onValueChange={(value) => setModel(value)} />"],
          reasoningEffort !== undefined && ["reasoningEffort is not a prop", "<ModelPicker effort={effort} onEffortChange={setEffort} />"],
          searchable !== undefined && ["searchable is not a prop; the search shows from searchFrom models", "<ModelPicker searchFrom={0} />"],
          showSearch !== undefined && ["showSearch is not a prop; the search shows from searchFrom models", "<ModelPicker searchFrom={0} />"],
          all.some((model) => model.short !== undefined || model.abbreviation !== undefined) && [
            "a model's short form is shortName, so the button showed its name",
            '<ModelPicker models={[{ value: "claude-sonnet-5", name: "Claude Sonnet 5", shortName: "Sonnet" }]} />',
          ],
          all.length === 0 &&
            !reason.off && ["there are no models to choose from; while they load, say why",  `<ModelPicker label="${label}" models={[]} disabledReason="Models appear once you're signed in" />`],
          all.length > 0 &&
            chosenValue !== null &&
            chosen === undefined && [`value "${chosenValue}" is not one of the models, so the button shows none`, `<ModelPicker value="${all[0]!.value}" models={models} />`],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  // Enough models arriving to bring the search (or few enough to drop it) swap the model button for another. React lets go
  // of the old button before it leaves the page, so one that had focus then hands it to the new one.
  const refocus = useRef(false);
  const buttonRef = useRef<HTMLDivElement | null>(null);
  const [keepFocus] = useState(() => (button: HTMLDivElement) => {
    buttonRef.current = button;
    return () => {
      refocus.current = button === button.ownerDocument.activeElement;
    };
  });
  const triggerRef = useMergedRef(ref, keepFocus);
  useLayoutEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    buttonRef.current!.focus();
  });

  // The model button, the same with the search or without.
  const modelButton = {
    label,
    value: chosen ? chosen.value : null,
    onValueChange: (next: string) => {
      const model = all.find((entry) => entry.value === next);
      // The effort carries over when the new model offers it; else the new model's own.
      const kept = effortsOf(model).find((entry) => entry.value === effortShown?.value);
      const nextEffort = (kept ?? defaultEffortOf(model))?.value ?? null;
      setOwnValue(next);
      setOwnEffort(nextEffort);
      onValueChange?.(next, nextEffort);
    },
    disabled,
    reason,
    shown: (
      // The whole name is the button's text at every width, so screen readers hear it; the short form is for the eye.
      <span data-slot="model-picker-forms" className={fitClasses.forms}>
        <span data-slot="model-picker-value" className={short ? fitClasses.name.full : undefined}>
          {name}
        </span>
        {short && <span data-slot="model-picker-name-short" aria-hidden="true" data-short={short} className={cn(fitClasses.short, fitClasses.name.short)} />}
      </span>
    ),
    triggerRef,
    returnTo,
  };
  return (
    <span ref={rootRef} data-slot="model-picker" data-ouro="model-picker" className={cn(fitClasses.root, className)}>
      <span data-slot="model-picker-sizer-least" aria-hidden="true" inert className={fitClasses.least}>
        <CopyButtons texts={least} />
      </span>
      <FitSteps steps={steps}>
      {all.length >= searchFrom ? (
        <ModelList {...modelButton} models={models} searchPlaceholder={searchPlaceholder} emptyLabel={emptyLabel} footer={footer} />
      ) : (
        <SelectList {...modelButton} part="trigger" groups={groupRows(models, "")} footer={footer} />
      )}
      {effortShown && (
        <SelectList
          // A model's efforts are its own list: a new model gets a new one, so Base UI never carries a choice from the last.
          key={chosen!.value}
          part="effort"
          label={effortLabel}
          value={effortShown.value}
          onValueChange={(next) => {
            setOwnEffort(next);
            onEffortChange?.(next);
          }}
          disabled={disabled || reason.off}
          groups={[{ rows: efforts }]}
          shown={
            <span data-slot="model-picker-forms" className={fitClasses.forms}>
              <span data-slot="model-picker-value" className={fitClasses.effort.full}>
                {effortShown.name}
              </span>
              {/* An effort whose one word is its name never shows it: the word's step is then the same width as the one before. */}
              <span data-slot="model-picker-effort-word" aria-hidden="true" data-short={effortShown.shortName} className={cn(fitClasses.short, fitClasses.effort.word)} />
              <EffortMeter level={efforts.findIndex((entry) => entry.value === effortShown.value)} count={efforts.length} />
            </span>
          }
          returnTo={returnTo}
        />
      )}
      </FitSteps>
    </span>
  );
}
