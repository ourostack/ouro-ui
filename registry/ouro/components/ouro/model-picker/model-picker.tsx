"use client";

import { Select as BaseSelect } from "@base-ui/react/select";
import { useMemo, useRef, useState, type JSX, type ReactNode, type Ref, type RefObject } from "react";
import { Badge } from "@/registry/ouro/components/ouro/badge/badge";
import { Tooltip } from "@/registry/ouro/components/ouro/tooltip/tooltip";
import {
  chevronClass,
  effortsOf,
  flattenModels,
  isModelGroup,
  optionClass,
  optionNameClass,
  optionNoteClass,
  popupWidthClass,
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
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useDisabledReason, type DisabledReasonWiring } from "@/registry/ouro/lib/ouro/disabled-reason";
import { controlRef } from "@/registry/ouro/lib/ouro/control-ref";
import { floatingPositionMethod } from "@/registry/ouro/lib/ouro/floating";
import { holdPageAtPress } from "@/registry/ouro/lib/ouro/page-scroll-hold";
import { PortalScope, usePortalContainer } from "@/registry/ouro/lib/ouro/portal-container";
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
   * `{ label: "Premium", models: [...] }`. A model takes a `description`, a `badge` and a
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

interface PickerProps {
  part: "trigger" | "effort";
  label: string;
  value: string | null;
  onValueChange: (value: string) => void;
  disabled: boolean;
  /** The reason wiring, for the model button only. */
  reason?: DisabledReasonWiring | undefined;
  /** The rows, under their headings. */
  groups: ReadonlyArray<{ label?: string | undefined; rows: readonly Row[] }>;
  /** What the button shows. */
  shown: ReactNode;
  triggerRef?: Ref<HTMLDivElement> | undefined;
  returnTo: ReturnTo;
}

interface Row {
  value: string;
  name: string;
  note?: string | undefined;
  badge?: string | undefined;
  off?: boolean | undefined;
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

/** One button and its list: the model's, or the effort's. */
function Picker({ part, label, value, onValueChange, disabled, reason, groups, shown, triggerRef, returnTo }: PickerProps): JSX.Element {
  // Phones (below sm, with a coarse pointer) get the list as a bottom sheet, as Select does.
  // Stryker disable next-line BooleanLiteral: only a server render reads this default, and the list renders only open, after hydration.
  const sheet = useMediaQuery(sheetQuery, false);
  const presentation = sheet ? "sheet" : undefined;
  const portal = usePortalContainer("ModelPicker", true);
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
      <span data-slot="model-picker-text" className="col-start-2 min-w-0">
        <span data-slot="model-picker-heading" className="flex items-center gap-2">
          <BaseSelect.ItemText data-slot="model-picker-name" className={optionNameClass}>
            {entry.name}
          </BaseSelect.ItemText>
          {entry.badge && <Badge variant="outline">{entry.badge}</Badge>}
        </span>
        {entry.note && <span data-slot="model-picker-description" className={optionNoteClass}>{entry.note}</span>}
      </span>
    </BaseSelect.Item>
  );
  return (
    <BaseSelect.Root<string, false>
      value={value}
      onValueChange={(next) => {
        // Stryker disable next-line ConditionalExpression: a Select of one value never clears it, so Base UI never passes null here.
        /* istanbul ignore else @preserve -- a Select of one value never clears it, so Base UI never passes null here */
        if (next !== null) onValueChange(next);
      }}
      disabled={reason?.off ? false : disabled}
      // A reasoned picker stays focusable, so it opens nothing.
      onOpenChange={(_open, details) => {
        if (reason?.off) details.cancel();
      }}
      inputRef={markInput}
    >
      {(() => {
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
        onFocus={(event) => returnTo.onFocus(event.relatedTarget)}
      >
        <TouchTarget />
        {shown}
        <ChevronIcon />
      </BaseSelect.Trigger>
        );
        return reason?.wrapped ? <Tooltip content={reason.reason}>{trigger}</Tooltip> : trigger;
      })()}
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
              {sheet && (
                <div data-slot="model-picker-title" aria-hidden="true" className={sheetTitleClass}>
                  {label}
                </div>
              )}
              <BaseSelect.List data-slot="model-picker-list" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {groups.map((group, index) =>
                  group.label === undefined ? (
                    group.rows.map(row)
                  ) : (
                    <BaseSelect.Group key={`${index}:${group.label}`} data-slot="model-picker-group" className="block py-0.5">
                      <BaseSelect.GroupLabel data-slot="model-picker-label" className={groupLabelClass}>{group.label}</BaseSelect.GroupLabel>
                      {group.rows.map(row)}
                    </BaseSelect.Group>
                  ),
                )}
              </BaseSelect.List>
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

/** A model's row in the list: its line is the reason it is off, else its description. */
const modelRow = (model: ModelPickerModel): Row => ({
  value: model.value,
  name: model.name,
  note: model.disabledReason ?? model.description,
  badge: model.badge,
  off: model.disabledReason !== undefined,
});

/**
 * The model an agent's reply will come from, in the actions row of a `Composer`: a quiet button
 * with the chosen model's name that opens the list of models, each with its name, an optional
 * line on what it is good for and an optional badge (a cost multiplier such as `"0.33x"`, or
 * `"Preview"`), under optional headings. A model that can't be chosen now says why on its row.
 * When the chosen model offers `efforts`, a second button beside it shows and changes the
 * reasoning effort, which starts at the model's `defaultEffort`. Before the models load, pass
 * `disabledReason`: the button says its label, stays focusable and says why it is off.
 *
 * The list opens above the button, as a Composer sits at the bottom of a chat; on a phone it is a
 * bottom sheet. Arrow keys, typing a name's first letters, Enter and Escape work as in `Select`.
 * Opened from the Composer's text, the list gives focus back to the text when it closes, with the
 * caret where it was, so the person goes on writing; opened otherwise, focus goes back to the button.
 *
 * Use `Select` instead to choose a value in a form, with a label above it, and `Combobox` when
 * there are so many models that people need to type to filter them.
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/model-picker
 * @claim "The model an agent's reply will come from" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > lists the models under their headings, each with its line and badge, and checks the chosen one)
 * @claim "A model that can't be chosen now says why on its row" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > shows why a model is off on its row, which can't be chosen)
 * @claim "a second button beside it shows and changes the reasoning effort" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > shows the reasoning effort of a model that has efforts, as a second button that changes it)
 * @claim "The list opens above the button" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > opens its list above the button, as a composer sits at the bottom of a chat)
 * @claim "on a phone it is a bottom sheet" registry/ouro/components/ouro/model-picker/model-picker.touch.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.touch.test.tsx::opens as a bottom sheet headed by its label, with 44px rows, and a tap chooses and closes)
 * @claim "Arrow keys, typing a name's first letters, Enter and Escape work" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > chooses with the keyboard: arrows, the first letters of a name, and Enter)
 * @claim "the list gives focus back to the text when it closes, with the caret where it was" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > puts focus back in the Composer's text, caret where it was, after a pick made from the text)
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
          all.length === 0 &&
            !reason.off && ["there are no models to choose from; while they load, say why",  `<ModelPicker label="${label}" models={[]} disabledReason="Models appear once you're signed in" />`],
          all.length > 0 &&
            chosenValue !== null &&
            chosen === undefined && [`value "${chosenValue}" is not one of the models, so the button shows none`, `<ModelPicker value="${all[0]!.value}" models={models} />`],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  const modelGroups = useMemo(() => models.map((entry) => (isModelGroup(entry) ? { label: entry.label, rows: entry.models.map(modelRow) } : { rows: [modelRow(entry)] })), [models]);
  const effortGroups = useMemo(() => [{ rows: efforts.map((entry) => ({ value: entry.value, name: entry.name })) }], [efforts]);

  return (
    <span ref={rootRef} data-slot="model-picker" data-ouro="model-picker" className={cn("inline-flex min-w-0 max-w-full items-center gap-0.5", className)}>
      <Picker
        part="trigger"
        label={label}
        value={chosen ? chosen.value : null}
        onValueChange={(next) => {
          const model = all.find((entry) => entry.value === next);
          // The effort carries over when the new model offers it; else the new model's own.
          const kept = effortsOf(model).find((entry) => entry.value === effortShown?.value);
          const nextEffort = (kept ?? defaultEffortOf(model))?.value ?? null;
          setOwnValue(next);
          setOwnEffort(nextEffort);
          onValueChange?.(next, nextEffort);
        }}
        disabled={disabled}
        reason={reason}
        groups={modelGroups}
        shown={<span data-slot="model-picker-value" className="min-w-0 truncate">{chosen?.name ?? label}</span>}
        triggerRef={ref}
        returnTo={returnTo}
      />
      {effortShown && (
        <Picker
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
          groups={effortGroups}
          shown={<span data-slot="model-picker-value" className="min-w-0 truncate">{effortShown.name}</span>}
          returnTo={returnTo}
        />
      )}
    </span>
  );
}
