"use client";

import { Menu as BaseMenu } from "@base-ui/react/menu";
import { createContext, useContext, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent, type JSX, type ReactNode, type Ref, type RefCallback, type RefObject } from "react";
import { Tooltip } from "@/registry/ouro/components/ouro/tooltip/tooltip";
import {
  badgeClass,
  chevronClass,
  choiceClass,
  contextWindowsOf,
  effortClass,
  effortsOf,
  emptyClass,
  footerClass,
  fitClasses,
  flattenModels,
  isModelGroup,
  listWidthClass,
  markClass,
  markedTextClass,
  menuWidthClass,
  markOf,
  matchesModel,
  ownMarkClass,
  optionNameClass,
  optionNoteClass,
  popupWidthClass,
  rowClass,
  rowValueClass,
  searchClass,
  searchInputClass,
  separatorClass,
  surfaceClass,
  triggerClass,
  type ModelPickerModel,
  type ModelPickerModels,
} from "@/registry/ouro/components/ouro/model-picker/model-picker-styles";
import {
  backdropClass,
  groupLabelClass,
  itemIndicatorClass,
  popupClass,
  positionerClass,
  sheetQuery,
  sheetTitleClass,
} from "@/registry/ouro/components/ouro/select/select-styles";
import { centerInput } from "@/registry/ouro/lib/ouro/input-center";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useDisabledReason } from "@/registry/ouro/lib/ouro/disabled-reason";
import { floatingPositionMethod } from "@/registry/ouro/lib/ouro/floating";
import { lastInput } from "@/registry/ouro/lib/ouro/last-input";
import { holdPageAtPress } from "@/registry/ouro/lib/ouro/page-scroll-hold";
import { PortalScope, usePortalContainer } from "@/registry/ouro/lib/ouro/portal-container";
import { TouchTarget } from "@/registry/ouro/lib/ouro/touch-target";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { useKeyboardScrollable } from "@/registry/ouro/lib/ouro/use-keyboard-scrollable";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { useMediaQuery } from "@/registry/ouro/lib/ouro/use-media-query";

export type { ModelPickerContextWindow, ModelPickerEffort, ModelPickerGroup, ModelPickerModel, ModelPickerModels } from "@/registry/ouro/components/ouro/model-picker/model-picker-styles";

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
   * Called when the person chooses a model, with its `value`, the effort it will run at and its context window: each
   * the one chosen so far when the new model offers it, else the new model's default (or its first), or `null` for a
   * model without `efforts` or `contextWindows`. Save them at once.
   * @claim "Called when the person chooses a model" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > gives onValueChange the effort and context window the new model runs at: the one chosen when it offers it, else its default, else its first)
   */
  onValueChange?: ((value: string, effort: string | null, contextWindow: string | null) => void) | undefined;
  /**
   * The chosen effort's `value`, when you keep it. One the chosen model does not offer shows as
   * the model's `defaultEffort`. Pair it with `onEffortChange`, and save the effort `onValueChange` gives too.
   */
  effort?: string | null | undefined;
  /** Called with the effort's `value` when the person chooses one from the Effort menu. */
  onEffortChange?: ((effort: string) => void) | undefined;
  /** The Effort row's label in the picker's menu, which names its menu too. @default "Effort" */
  effortLabel?: string | undefined;
  /**
   * The chosen context window's `value`, when you keep it. One the chosen model does not offer shows as the model's
   * `defaultContextWindow`. Pair it with `onContextWindowChange`, and save the window `onValueChange` gives too.
   */
  contextWindow?: string | null | undefined;
  /** Called with the context window's `value` when the person chooses one from the Context window menu. */
  onContextWindowChange?: ((contextWindow: string) => void) | undefined;
  /** The Context window row's label in the picker's menu, which names its menu too. @default "Context window" */
  contextWindowLabel?: string | undefined;
  /** The row at the end of the model list that opens the models marked `more`. @default "More models" */
  moreLabel?: string | undefined;
  /** The row at the top of a menu shown as a phone's sheet, which goes back to the menu before it. @default "Back" */
  backLabel?: string | undefined;
  /**
   * The search's prompt and name, at the top of the model list. Translate it with your app.
   * @default "Search"
   */
  searchPlaceholder?: string | undefined;
  /**
   * The number of models (in every group, those that can't be chosen too) from which the list has a search at its
   * top. `0` always shows it, `Infinity` never.
   * @default 8
   * @claim "from which the list has a search at its" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker search > shows the search from eight models, counting every group and the models that can't be chosen)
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

/** The root list's way of handing focus back, which a list beside a row shares, since choosing in it closes the menus. */
const ReturnFocus = createContext<(() => HTMLElement | true) | undefined>(undefined);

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

interface Row {
  value: string;
  name: string;
  note?: string | undefined;
  badge?: string | undefined;
  off?: boolean | undefined;
  provider?: string | undefined;
  mark?: ReactNode;
}

/** A check mark, in the text color. */
function CheckIcon(): JSX.Element {
  return (
    <svg data-slot="model-picker-chevron" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 8.5l3.5 3.5L13 4.5" />
    </svg>
  );
}

/** An invisible button, as wide as the button draws these texts: the model's name, then its effort, after the model's mark when it has its own. */
function CopyButtons({ texts, mark }: { texts: string[]; mark: boolean }): JSX.Element {
  const [name, effort] = texts;
  // Stryker disable next-line ConditionalExpression: a step that drops the name leaves an empty hidden span, which measures nothing.
  const named = name !== undefined && <span data-slot="model-picker-sizer-name" data-short={name} className={fitClasses.short} />;
  // Stryker disable next-line ConditionalExpression: a step without an effort leaves an empty hidden span, which measures nothing.
  const efforted = effort !== undefined && <span data-slot="model-picker-sizer-name" data-short={effort} className={cn(fitClasses.short, effortClass)} />;
  return (
    <span data-slot="model-picker-sizer-button" className={fitClasses.copyButton}>
      {mark && <span data-slot="model-picker-sizer-mark" className={ownMarkClass} />}
      {named}
      {efforted}
    </span>
  );
}

/** The steps the buttons take, as `fitClasses` describes them: a row a step, its room holding the next step's row. */
function FitSteps({ steps, mark, children, depth = 0 }: { steps: string[][]; mark: boolean; children: ReactNode; depth?: number }): JSX.Element {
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
        <FitSteps steps={steps} mark={mark} depth={depth + 1}>
          {children}
        </FitSteps>
      </span>
      <span data-slot="model-picker-sizer-copy" aria-hidden="true" inert className={fitClasses.copy}>
        <CopyButtons texts={steps[depth]!} mark={mark} />
      </span>
    </span>
  );
}

/** A phone's sheet heading: the label, so the person sees what they are choosing. */
const sheetTitle = (label: string) => (
  <div data-slot="model-picker-title" aria-hidden="true" className={sheetTitleClass}>
    {label}
  </div>
);

/** What a row shows beside its check: its mark, its name (after its provider, for screen readers) and badge, and its line. */
function rowText(entry: Row, name: ReactNode): JSX.Element {
  const mark = entry.mark ?? (entry.provider && markOf(entry.provider));
  return (
    <span data-slot="model-picker-text" className={cn("col-start-2 min-w-0", !!mark && markedTextClass)}>
      {mark && (
        <span data-slot="model-picker-mark" data-provider={entry.provider} aria-hidden="true" className={entry.mark ? ownMarkClass : markClass}>
          {mark}
        </span>
      )}
      <span data-slot="model-picker-heading" className="flex min-w-0 items-center gap-1.5">
        {entry.provider && <span data-slot="model-picker-provider" className="sr-only">{`${entry.provider}, `}</span>}
        {name}
        {entry.badge && <span data-slot="model-picker-badge" className={badgeClass}>{entry.badge}</span>}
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

/** The app's footer line under the model list, drawn only when there is something to say. */
const hasFooter = (footer: ReactNode) => !(footer === undefined || footer === null || footer === false || footer === "");
const footerOf = (footer: ReactNode) =>
  !hasFooter(footer) ? null : (
    <div data-slot="model-picker-footer" className={footerClass}>
      {footer}
    </div>
  );

/** A list's rows under their headings: a model outside a group is a group without a heading. */
type Groups = ReadonlyArray<{ key?: string | undefined; label?: string | undefined; rows: readonly Row[] }>;

/** The models a search matches, of those `keep` keeps, under their headings; a heading left empty hides. */
const groupRows = (models: ModelPickerModels, query: string, keep: (model: ModelPickerModel) => boolean): Groups =>
  models
    .map((entry, index) => {
      const { label: heading, models: list } = isModelGroup(entry) ? entry : { label: undefined, models: [entry] };
      return { key: `${index}:${heading}`, label: heading, rows: list.filter((model) => keep(model) && matchesModel(model, query)).map(modelRow) };
    })
    .filter((group) => group.rows.length > 0);

/** A chevron pointing to the inline end, after a row that opens a menu; turned, the Back row's. */
function SubmenuIcon({ back }: { back?: boolean }): JSX.Element {
  return (
    <svg data-slot="model-picker-icon" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={cn(chevronClass, back ? "rotate-180 rtl:rotate-0" : "rtl:rotate-180")}>
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
  );
}

/** After a press opens a sheet, focus is moved off the search once Base UI has placed it there, so focus rests on the sheet and the phone's keyboard stays down; a press on the search keeps it. */
function takeFocus(popup: HTMLDivElement | null): (() => void) | undefined {
  /* istanbul ignore next @preserve -- the ref callback is called with null only when its cleanup is unused */
  // Stryker disable next-line ConditionalExpression: only a phone's sheet takes focus, and the mutation run has no phone.
  if (!popup) return undefined;
  // Stryker disable next-line ConditionalExpression,StringLiteral: only a phone's sheet takes focus, and the mutation run has no phone.
  const byTouch = () => lastInput() !== "keyboard";
  let pressed = false;
  const press = (event: PointerEvent) => {
    // Stryker disable next-line ConditionalExpression: only a phone's sheet takes focus, and the mutation run has no phone.
    if ((event.target as Element).closest("[data-ouro-part=search]")) pressed = true;
  };
  popup.addEventListener("pointerdown", press);
  // Base UI may place focus in the search after the frames below, on a slow device, so until a press, focus that lands there comes back to the sheet.
  // Stryker disable next-line BlockStatement: only a phone's sheet takes focus, and the mutation run has no phone.
  const leave = (event: FocusEvent) => {
    // Stryker disable next-line ConditionalExpression,ObjectLiteral,BooleanLiteral,CallExpression: only a phone's sheet takes focus, and the mutation run has no phone.
    if (!pressed && byTouch() && (event.target as Element).matches("[data-ouro-part=search]")) popup.focus({ preventScroll: true });
  };
  // Stryker disable next-line StringLiteral,CallExpression: only a phone's sheet takes focus, and the mutation run has no phone.
  popup.addEventListener("focusin", leave);
  let outer = 0;
  let inner = 0;
  outer = requestAnimationFrame(() => {
    inner = requestAnimationFrame(() => {
      const active = popup.ownerDocument.activeElement;
      // Stryker disable next-line ConditionalExpression,LogicalOperator,OptionalChaining,ObjectLiteral,BooleanLiteral: only a phone's sheet takes focus, and the mutation run has no phone.
      if (byTouch() && !pressed && (!popup.contains(active) || active?.matches("[data-ouro-part=search]"))) popup.focus({ preventScroll: true });
    });
  });
  // Stryker disable next-line BlockStatement: the cleanup only lets go of a frame and listeners on a sheet that is leaving, which nothing observes.
  return () => {
    // Stryker disable next-line CallExpression: the cleanup only lets go of a frame and listeners on a sheet that is leaving, which nothing observes.
    cancelAnimationFrame(outer);
    // Stryker disable next-line CallExpression: the cleanup only lets go of a frame and listeners on a sheet that is leaving, which nothing observes.
    cancelAnimationFrame(inner);
    // Stryker disable next-line CallExpression,StringLiteral: the cleanup only lets go of a frame and listeners on a sheet that is leaving, which nothing observes.
    popup.removeEventListener("pointerdown", press);
    // Stryker disable next-line CallExpression,StringLiteral: the cleanup only lets go of a frame and listeners on a sheet that is leaving, which nothing observes.
    popup.removeEventListener("focusin", leave);
  };
}

/** Base UI sends focus that lands on the sheet itself on to the search; after a touch or pen it stays, so the phone's keyboard stays down. */
function keepSheetFocus(event: ReactFocusEvent<HTMLDivElement> & { preventBaseUIHandler: () => void }) {
  const input = lastInput();
  // Stryker disable next-line ConditionalExpression,LogicalOperator,EqualityOperator,StringLiteral: only a phone's sheet runs this, which the touch tests check and the mutation run's browser has no finger for.
  if (event.target === event.currentTarget && (input === "touch" || input === "pen")) event.preventBaseUIHandler();
}

/** What Base UI places a menu against in place of an element: a box, and the element it belongs to, whose moves and resizes it follows. */
type Anchor = { getBoundingClientRect: () => DOMRect; readonly contextElement: Element | undefined };

/**
 * The button as the first menu is placed against it: its laid-out box, not the smaller one a press draws while its scale
 * runs. The menu opens on the press, so Base UI first measures the button mid-scale, and again inside the resize report
 * a frame later, when the scale may have moved on: the room it gives the menu then changes, and a menu as tall as its
 * room resizes inside that report, which WebKit reports as a ResizeObserver loop (#6672). The scale keeps the box's
 * centre, and the computed width and height (the button is `box-border`) are its laid-out size. `ref` goes on the button.
 */
function layoutAnchor(): { anchor: Anchor; ref: RefCallback<HTMLElement> } {
  let button: HTMLElement | undefined;
  const anchor: Anchor = {
    get contextElement() {
      return button;
    },
    getBoundingClientRect() {
      const drawn = button!.getBoundingClientRect();
      const style = getComputedStyle(button!);
      const width = parseFloat(style.width);
      const height = parseFloat(style.height);
      return new DOMRect(drawn.x + (drawn.width - width) / 2, drawn.y + (drawn.height - height) / 2, width, height);
    },
  };
  // React calls the ref with null as the button goes.
  return { anchor, ref: (element) => void (button = element ?? undefined) };
}

/** A menu's panel: above the button for the first, beside its row for the others, or a phone's sheet, above a Dialog's or Sheet's layers as Select's list is. */
function Surface({ sheet, label, sub, side, anchor, className, finalFocus, children }: { sheet: boolean; label: string; sub?: boolean; side?: "left" | "right" | undefined; anchor?: Anchor; className: string; finalFocus?: (() => HTMLElement | true) | undefined; children: ReactNode }): JSX.Element {
  // Stryker disable next-line BooleanLiteral,StringLiteral: the name and flag only word a development message and pick a layer a story cannot tell apart.
  const portal = usePortalContainer("ModelPicker", true);
  const presentation = sheet ? "sheet" : undefined;
  const surface = (
    <BaseMenu.Portal data-slot="model-picker-portal" {...portal} data-ouro="model-picker-portal" className="relative isolate z-[calc(var(--ouro-layer)+1000)]">
      <PortalScope>
        {sheet && <BaseMenu.Backdrop data-slot="model-picker-backdrop" className={backdropClass} />}
        <BaseMenu.Positioner
          data-slot="model-picker-positioner"
          className={positionerClass}
          positionMethod={floatingPositionMethod}
          // The first opens above the button, as a Composer sits at the bottom of a chat; the others beside their rows, their first row level with it.
          // Stryker disable next-line ObjectLiteral,UnaryOperator: the pixel gap and shift of a submenu beside its row are visual.
          {...(sub ? { side, sideOffset: 4, alignOffset: -4 } : { side: "top", align: "start", sideOffset: 6 })}
          anchor={anchor}
          collisionPadding={8}
          data-ouro-presentation={presentation}
        >
          <BaseMenu.Popup tabIndex={-1} ref={sheet ? takeFocus : undefined} onFocus={sheet ? keepSheetFocus : undefined} data-slot="model-picker-content" data-ouro="model-picker-popup" data-ouro-presentation={presentation} aria-label={label} className={sheet ? popupClass : cn(surfaceClass, className)} finalFocus={finalFocus}>
            {sheet && sheetTitle(label)}
            {children}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </PortalScope>
    </BaseMenu.Portal>
  );
  // Stryker disable next-line BooleanLiteral,ConditionalExpression: the guard wrapper only hides two focus guards from VoiceOver in WebKit on Apple platforms, which the mutation run does not use.
  if (!sub) return surface;
  // A list beside a row leaves Base UI's two focus guards in the menu before it. In WebKit on Apple platforms they are
  // role="button", for VoiceOver's cursor, and a menu may hold no buttons, so they are hidden there as elsewhere, as Menu's
  // submenus hide theirs; Tab still stops on them.
  return (
    <span ref={hideGuardRoles} data-slot="model-picker-guards" className="absolute">
      {surface}
    </span>
  );
}

/** Hides from screen readers the focus guards Base UI gives a role in this holder, now and as they come. */
function hideGuardRoles(holder: HTMLSpanElement | null): (() => void) | undefined {
  /* istanbul ignore next @preserve -- the ref callback is called with null only when its cleanup is unused */
  // Stryker disable next-line ConditionalExpression,BlockStatement: React calls the ref with null only when its cleanup is not used, so the holder is always there.
  if (!holder) return undefined;
  const hide = () => {
    for (const guard of holder.querySelectorAll("[data-base-ui-focus-guard][role]")) {
      guard.removeAttribute("role");
      guard.setAttribute("aria-hidden", "true");
    }
  };
  const observer = new MutationObserver(hide);
  // Base UI mounts a guard without a role and gives it one a render later, so a change of role is all to watch for.
  observer.observe(holder, { subtree: true, attributeFilter: ["role"] });
  // Stryker disable next-line ArrowFunction: letting go of the observer on a holder that is leaving has no effect to see.
  return () => observer.disconnect();
}

interface SubmenuProps {
  marks: Marks;
  /** What the row chooses, which names its menu too. */
  label: string;
  /** The choice now, shown at the row's end. */
  value?: string | undefined;
  sheet: boolean;
  backLabel: string;
  className: string;
  /** The search, for a menu that has one. */
  filter?: { filter: null; value: string; onValueChange: (value: string) => void; autoHighlight: boolean } | undefined;
  /** Called as the row is pressed. */
  onPress?: (() => void) | undefined;
  /** Lines the row's label up with the marks of the rows above it, past their check marks' column. */
  inset?: boolean | undefined;
  children: ReactNode;
}

/** A row of the first menu that opens its choices beside it, on hover, a press or the arrow key; on a phone, a sheet with a Back row at its top. */
function Submenu({ marks, label, value, sheet, backLabel, className, filter, onPress, inset, children }: SubmenuProps): JSX.Element {
  // Owned here, so the Back row can close only this menu.
  const [open, setOpen] = useState(false);
  // A list opens on the side of its row with more room, so a list opened from a list carries on away from the menus
  // before it rather than over them.
  const [side, setSide] = useState<"left" | "right">();
  const rowRef = useRef<HTMLDivElement>(null);
  const finalFocus = useContext(ReturnFocus);
  const menu = (
    <BaseMenu.SubmenuRoot
      open={open}
      onOpenChange={(next) => {
        const row = rowRef.current;
        // Stryker disable next-line ConditionalExpression,BlockStatement,LogicalOperator: only measures the row, for the side checked in the browser tests.
        if (next && row) {
          const { left, right } = row.getBoundingClientRect();
          // Stryker disable next-line EqualityOperator,ConditionalExpression,StringLiteral,ArithmeticOperator,CallExpression: a row exactly midway has room on both sides, and which side has room is decided by layout, and the browsers the mutation run uses move a list that has no room to the other side by themselves; the sides are checked in the browser tests.
          setSide(left > row.ownerDocument.documentElement.clientWidth - right ? "left" : "right");
        }
        setOpen(next);
      }}
    >
      <BaseMenu.SubmenuTrigger
        ref={rowRef}
        data-slot="model-picker-row"
        {...marks}
        openOnHover={!sheet}
        className={cn(rowClass, inset && "ps-8")}
        // A mouse's press that lands after its hover has opened the list would close it again in WebKit: a press opens it.
        onClick={() => {
          onPress?.();
          // Stryker disable next-line BooleanLiteral,CallExpression: the hover has opened the list by the time a mouse presses in Chromium; the press matters in WebKit, which the mutation run does not use.
          setOpen(true);
        }}
      >
        <span data-slot="model-picker-row-label" className="shrink-0">{label}</span>
        <span data-slot="model-picker-row-value" className={rowValueClass}>
          {value}
        </span>
        <SubmenuIcon />
      </BaseMenu.SubmenuTrigger>
      <Surface sheet={sheet} label={label} sub side={side} className={className} finalFocus={finalFocus}>
        {sheet && (
          <BaseMenu.Item data-slot="model-picker-back" data-ouro-control="model-picker" data-ouro-part="back" closeOnClick={false} onClick={() => setOpen(false)} className={rowClass}>
            <SubmenuIcon back />
            {backLabel}
          </BaseMenu.Item>
        )}
        {children}
      </Surface>
    </BaseMenu.SubmenuRoot>
  );
  return filter ? <BaseMenu.FilterProvider {...filter}>{menu}</BaseMenu.FilterProvider> : menu;
}

type Marks = { "data-ouro-control": "model-picker"; "data-ouro-part": string };

/** A row to choose, with a check on the chosen one; choosing it closes the menus. */
const choice = (marks: Marks) =>
  function ChoiceRow(entry: Row): JSX.Element {
    return (
      <BaseMenu.RadioItem
        key={entry.value}
        data-slot="model-picker-option"
        value={entry.value}
        label={entry.name}
        disabled={entry.off}
        closeOnClick
        {...marks}
        className={choiceClass}
      >
        <BaseMenu.RadioItemIndicator data-slot="model-picker-check" className={cn(itemIndicatorClass, "h-5")}>
          <CheckIcon />
        </BaseMenu.RadioItemIndicator>
        {rowText(entry, <span data-slot="model-picker-name" className={optionNameClass}>{entry.name}</span>)}
      </BaseMenu.RadioItem>
    );
  };

interface ModelItemsProps {
  searchRef: Ref<HTMLInputElement>;
  moreLabel: string;
  sheet: boolean;
  backLabel: string;
  models: ModelPickerModels;
  value: string | null;
  onValueChange: (value: string) => void;
  /** Whether the list is long enough for a search. */
  searchable: boolean;
  query: string;
  searchPlaceholder: string;
  emptyLabel: string;
  footer?: ReactNode;
}

const scrollClass = "min-h-0 flex-1 overflow-y-auto overscroll-contain outline-ring -outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid";

/**
 * The models the search matches, under their headings, with the search at the top of a long list. Before a search, the
 * models marked `more` (but the chosen one) wait under a More models row at the end.
 */
function ModelItems({ searchRef, moreLabel, sheet, backLabel, models, value, onValueChange, searchable, query, searchPlaceholder, emptyLabel, footer }: ModelItemsProps): JSX.Element {
  // Stryker disable next-line BooleanLiteral: keyboard scrolling of the list is a phone sheet's, and the touch tests cover it, not the desktop mutation run.
  const scrollRef = useKeyboardScrollable<HTMLDivElement>(true);
  // Stryker disable next-line StringLiteral: the marker is read by the controls census, not by a test in the mutation run.
  const row = choice({ "data-ouro-control": "model-picker", "data-ouro-part": "option" });
  const later = (model: ModelPickerModel) => !query && model.more === true && model.value !== value;
  const rest = groupRows(models, "", later);
  const radios = (groups: Groups) => (
    // `value` is null while no model is chosen, which keeps the group controlled with nothing checked. Base UI types the
    // group by its value, so the handler takes that type too; Base UI calls it with a radio item's value only, a string.
    <BaseMenu.RadioGroup value={value} onValueChange={(next: string | null) => onValueChange(next as string)}>
      {groups.map((group) =>
        group.label === undefined ? (
          group.rows.map(row)
        ) : (
          <BaseMenu.Group key={group.key} data-slot="model-picker-group" className="block py-0.5">
            <BaseMenu.GroupLabel data-slot="model-picker-label" className={groupLabelClass}>
              {group.label}
            </BaseMenu.GroupLabel>
            {group.rows.map(row)}
          </BaseMenu.Group>
        ),
      )}
    </BaseMenu.RadioGroup>
  );
  const items = (
    <>
      {radios(groupRows(models, query, (model) => !later(model)))}
      {rest.length > 0 && (
        <>
          <BaseMenu.Separator data-slot="model-picker-separator" className={separatorClass} />
          <Submenu marks={{ "data-ouro-control": "model-picker", "data-ouro-part": "more-models" }} label={moreLabel} sheet={sheet} backLabel={backLabel} className={popupWidthClass} inset>
            {radios(rest)}
          </Submenu>
        </>
      )}
    </>
  );
  if (!searchable) {
    return (
      <>
        <div ref={scrollRef} data-ouro-control="model-picker" role="group" data-ouro-part="list" data-slot="model-picker-list" className={scrollClass}>
          {items}
        </div>
        {footerOf(footer)}
      </>
    );
  }
  return (
    <>
      {/* Base UI keeps focus in the search, so typing filters while the arrow keys move through the models. */}
      <div data-slot="model-picker-search" className={searchClass}>
        <BaseMenu.Input
          ref={searchRef}
          data-slot="model-picker-input"
          data-ouro-control="model-picker"
          data-ouro-part="search"
          aria-label={searchPlaceholder}
          placeholder={searchPlaceholder}
          className={searchInputClass}
          // The list keeps the size it opened at as typing filters it, so the search stays where it is.
          onInput={(event) => {
            const popup = event.currentTarget.closest<HTMLElement>("[data-slot=model-picker-content]")!;
            popup.style.minHeight ||= getComputedStyle(popup).height;
          }}
        />
      </div>
      <BaseMenu.Empty data-slot="model-picker-empty" className={emptyClass}>
        {emptyLabel}
      </BaseMenu.Empty>
      <div ref={scrollRef} data-ouro-control="model-picker" role="group" data-ouro-part="list" data-slot="model-picker-list" className={`${scrollClass} border-0 border-t border-solid border-border ${hasFooter(footer) ? "" : "border-b"}`}>
        <BaseMenu.List>{items}</BaseMenu.List>
      </div>
      {footerOf(footer)}
    </>
  );
}

/** The context window a model runs with until the person picks one: its `defaultContextWindow` when it offers it, else its first. */
const defaultContextOf = (model: ModelPickerModel | undefined) => {
  const windows = contextWindowsOf(model);
  // Stryker disable next-line OptionalChaining: windows is empty without a model, so the find never reads it.
  return windows.find((entry) => entry.value === model?.defaultContextWindow) ?? windows[0];
};

/** The effort a model runs at until the person picks one: its `defaultEffort` when it offers it, else its first. */
const defaultEffortOf = (model: ModelPickerModel | undefined) => {
  const efforts = effortsOf(model);
  // Stryker disable next-line OptionalChaining: with no model there are no efforts, so find never calls this.
  return efforts.find((entry) => entry.value === model?.defaultEffort) ?? efforts[0];
};


/**
 * The model an agent's reply will come from, in the actions row of a `Composer`: a soft filled button with the chosen
 * model's name that opens the list of models, each with its name, an optional line on what it is good for, an optional badge
 * (a cost multiplier such as `"0.33x"`, or `"Preview"`) and an optional `provider`, drawn as a small round mark with its
 * first letter (or the app's own `mark`, which the button shows too), under optional headings. A model that can't be
 * chosen now says why on its row, and the models marked `more` wait under a More models row at the list's end. When the
 * chosen model offers `efforts` or `contextWindows`, the button shows its effort too, muted after the name, and opens a
 * menu of rows, Model, Effort and Context window, each showing its choice now and opening its own list beside it; each
 * starts at the model's default. Before the models load, pass `disabledReason`: the button says its label, stays
 * focusable and says why it is off.
 *
 * The menu opens above the button, as a Composer sits at the bottom of a chat, and a row's list opens beside it, on
 * hover, a press or the arrow key, on whichever side has room. A long list of models (from `searchFrom`, eight by
 * default) has a search at its top, which opening the list with a press or a key puts focus in. Typing filters every
 * model, those under More models too, by name, provider and description, ignoring case and accents; a heading with no
 * model left hides, and a line
 * says when none match. The arrow keys move through the models from the search, Enter picks, and Escape closes one
 * menu at a time. In a shorter list, typing a name's first letters moves to it. On a phone each menu is a bottom
 * sheet, a row's list with a Back row at its top. Opened from the Composer's text, the menu gives focus back to the
 * text when it closes, with the caret where it was, so the person goes on writing; opened otherwise, focus goes back
 * to the button.
 *
 * The button fits the room the picker has, on one line with no word cut short: as it narrows, it drops the effort,
 * then shows the model's `shortName`, then, for a model with its own `mark`, the mark alone. The menu shows the whole name and the effort at every width,
 * and screen readers hear the label, the whole name and the effort on the button at every width. The picker fills the slot it sits in (`flex-1` in a row, or the width of a block), with its
 * button at the start, and chooses its form with container queries on its own width. In a Composer's `actions` it
 * shares the text's row, with its button at the end beside the send button, stepping down in the room the text leaves,
 * and the actions go under the text only when even its smallest form can't fit there, as they did before it could
 * step down.
 *
 * Use `Select` instead to choose a value in a form, with a label above it, and `Combobox` to search
 * something other than models, or to search on your server.
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/model-picker
 * @claim "The model an agent's reply will come from" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > lists the models under their headings, each with its line and badge, and checks the chosen one)
 * @claim "A model that can't be chosen now says why on its row" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > shows why a model is off on its row, which can't be chosen)
 * @claim "The picker fills the slot it sits in" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > fills the slot it sits in, with its button at the start)
 * @claim "as they did before it could step down" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > keeps a Composer with a ModelPicker as tall as before at %i px, with draft %j)
 * @claim "an optional `provider`, drawn as a small round mark with its first letter" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker marks > marks each model with its provider's letter, hidden from screen readers, and reads the provider with the row)
 * @claim "Typing filters every model" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker search > finds models by each word of their name, provider or description, ignoring case and accents) verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker search > hides a heading with no match left, and says when nothing matches)
 * @claim "has a search at its top" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker search > puts focus in the search as the menu opens, and starts it empty each time)
 * @claim "eight by default" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker search > shows the search from eight models, counting every group and the models that can't be chosen)
 * @claim "The arrow keys move through the models from the search" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > chooses with the keyboard: an arrow opens the menu, the arrows move and Enter picks, and Escape closes) verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > gives focus back to its button when Escape closes a menu opened from the button)
 * @claim "Before the models load, pass `disabledReason`" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > says why it is off before the models load: focusable, described by the reason, opening nothing)
 * @claim "When the chosen model offers `efforts` or `contextWindows`" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > opens the model list at once for a model with no effort or context window, and a menu of rows for one with)
 * @claim "On a phone each menu is a bottom" registry/ouro/components/ouro/model-picker/model-picker.touch.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.touch.test.tsx::opens the effort list as a bottom sheet from its row, headed by its label, with a Back row and no search)
 * @claim "The button fits the room the picker has" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > steps down through its forms as it narrows: the name and effort, the name, then the short name)
 * @claim "The menu shows the whole name and the effort" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > lists every model by its whole name, whatever its short one)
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
    effortLabel = "Effort",
    contextWindow,
    onContextWindowChange,
    contextWindowLabel = "Context window",
    moreLabel = "More models",
    backLabel = "Back",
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
  const [ownContext, setOwnContext] = useState<string | null>(null);
  const chosenValue = value !== undefined ? value : ownValue;
  const chosenEffort = effort !== undefined ? effort : ownEffort;
  const all = flattenModels(models);
  const chosen = all.find((model) => model.value === chosenValue);
  const efforts = useMemo(() => effortsOf(chosen), [chosen]);
  const effortShown = efforts.find((entry) => entry.value === chosenEffort) ?? defaultEffortOf(chosen);
  const windows = contextWindowsOf(chosen);
  const chosenContext = contextWindow !== undefined ? contextWindow : ownContext;
  const contextShown = windows.find((entry) => entry.value === chosenContext) ?? defaultContextOf(chosen);
  const reason = useDisabledReason(props);
  const [rootRef, returnTo] = useReturnToText();
  const short = chosen?.shortName !== undefined && chosen.shortName !== chosen.name ? chosen.shortName : undefined;
  const name = chosen?.name ?? label;
  // The steps the button takes as the picker narrows, each as its texts: the effort goes first, then the name shortens,
  // then, for a model with its own mark, the name goes and the mark stays.
  // Stryker disable next-line ArrayDeclaration,LogicalOperator: the later steps only change how narrow the button can go, which the mutation run's window does not measure.
  const shortest = [short ?? name];
  const steps: string[][] = effortShown
    ? [[name, effortShown.name], [name], shortest]
    : // As many steps either way, so the button keeps its place in the tree, and focus, as a model's efforts come and go.
      // Stryker disable next-line ArrayDeclaration: without an effort only the later steps' widths are read; the first keeps the tree's depth.
      [[name], [name], shortest];
  // Stryker disable next-line ArrayDeclaration: a model with its own mark keeps the mark alone at the last step, and the mutation run's window does not measure it.
  const least = chosen?.mark ? [] : shortest;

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

  // A model with nothing else to choose opens its list from the button; one with an effort or context windows opens a
  // menu of Model, Effort and Context window. The menu is made anew as the two change places (or the search comes or goes), and the button, outside it,
  // stays the same, with its focus.
  const [handle] = useState(() => BaseMenu.createHandle());
  // Base UI activates this non-native button on Space release, even when the press began on a menu item.
  const spaceDown = useRef(false);
  const [{ anchor, ref: anchorRef }] = useState(layoutAnchor);
  const buttonRef = useMergedRef(ref, anchorRef);
  // Stryker disable next-line BooleanLiteral: the value before the first measurement, replaced on the first render in a browser.
  const sheet = useMediaQuery(sheetQuery, false);
  const [query, setQuery] = useState("");
  // Base UI focuses the search of a menu a press opens, but not of one the pointer opened on its way to the press: a press
  // on the Model row puts focus in the search, now or as it comes.
  const searchShownRef = useRef<HTMLInputElement | null>(null);
  const wantSearch = useRef(false);
  const pressModelRow = () => {
    wantSearch.current = true;
    searchShownRef.current?.focus();
  };
  const searchRef = (input: HTMLInputElement | null) => {
    centerInput(input);
    searchShownRef.current = input;
    if (wantSearch.current) input?.focus();
    // Stryker disable next-line ConditionalExpression,BooleanLiteral: the want only matters to a search that mounts again, which is a phone sheet reopening.
    if (!input) wantSearch.current = false;
  };
  const searchShown = all.length >= searchFrom;
  // Stryker disable next-line BooleanLiteral: the first row is highlighted as a person types on a phone too, where the sheet has no pointer to move it.
  const filter = searchShown ? { filter: null, value: query, onValueChange: setQuery, autoHighlight: true } : undefined;
  // A list with a search keeps one width as it filters; a short one is as wide as its widest row.
  const listWidth = searchShown ? listWidthClass : popupWidthClass;
  const pick = (next: string) => {
    const model = all.find((entry) => entry.value === next);
    // The effort carries over when the new model offers it; else the new model's own.
    const kept = effortsOf(model).find((entry) => entry.value === effortShown?.value);
    const nextEffort = (kept ?? defaultEffortOf(model))?.value ?? null;
    // So does the context window.
    const nextContext = (contextWindowsOf(model).find((entry) => entry.value === contextShown?.value) ?? defaultContextOf(model))?.value ?? null;
    setOwnValue(next);
    setOwnEffort(nextEffort);
    setOwnContext(nextContext);
    onValueChange?.(next, nextEffort, nextContext);
  };
  const list = (
    <ModelItems searchRef={searchRef} moreLabel={moreLabel} sheet={sheet} backLabel={backLabel} models={models} value={chosen ? chosen.value : null} onValueChange={pick} searchable={searchShown} query={query} searchPlaceholder={searchPlaceholder} emptyLabel={emptyLabel} footer={footer} />
  );
  const trigger = (
    <BaseMenu.Trigger
      handle={handle}
      render={<div />}
      nativeButton={false}
      // Base UI types the trigger as a button; rendered as a div (as Select's is, for VoiceOver), it is one.
      ref={buttonRef as Ref<HTMLButtonElement>}
      data-slot="model-picker-trigger"
      data-ouro-control="model-picker"
      data-ouro-part="trigger"
      aria-label={chosen ? [label, chosen.name, effortShown?.name].filter(Boolean).join(", ") : label}
      aria-describedby={reason.describedBy}
      disabled={disabled}
      {...(reason.off ? { "aria-disabled": true, "data-disabled": "" } : {})}
      className={triggerClass}
      {...holdPageAtPress.listButton}
      onFocus={(event) => returnTo.onFocus(event.relatedTarget)}
      onBlur={() => { spaceDown.current = false; }}
      onKeyDown={(event) => {
        holdPageAtPress.listButton.onKeyDown(event);
        // A repeat can land here from a Space still held since a menu item closed the menu: only a fresh press counts.
        if (event.key === " " && !event.repeat) spaceDown.current = !event.defaultPrevented;
      }}
      onKeyUp={(event) => {
        if (event.key === " ") {
          if (!spaceDown.current) event.preventDefault();
          // Not left to onBlur: focus moves into the menu a moment later, and not at all when the menu closes first.
          spaceDown.current = false;
        }
      }}
    >
      <TouchTarget />
      {chosen?.mark && (
        <span data-slot="model-picker-mark" aria-hidden="true" className={ownMarkClass}>
          {chosen.mark}
        </span>
      )}
      <span data-slot="model-picker-forms" className={cn(fitClasses.forms, !!chosen?.mark && fitClasses.markOnly)}>
        <span data-slot="model-picker-value" className={short ? fitClasses.name.full : undefined}>
          {name}
        </span>
        {short && <span data-slot="model-picker-name-short" aria-hidden="true" data-short={short} className={cn(fitClasses.short, fitClasses.name.short)} />}
      </span>
      {effortShown && (
        <span data-slot="model-picker-effort" className={cn(fitClasses.forms, effortClass, fitClasses.effort)}>
          {effortShown.name}
        </span>
      )}
    </BaseMenu.Trigger>
  );
  const menu = (
    <BaseMenu.Root
      handle={handle}
      onOpenChange={(next, details) => {
        // Off with a reason, the button takes focus but opens nothing.
        if (next && reason.off) details.cancel();
      }}
    >
      <Surface sheet={sheet} label={label} anchor={anchor} className={effortShown || contextShown ? menuWidthClass : listWidth} finalFocus={returnTo.finalFocus}>
        {effortShown || contextShown ? (
          <>
            <Submenu marks={{ "data-ouro-control": "model-picker", "data-ouro-part": "model" }} label={label} value={name} sheet={sheet} backLabel={backLabel} className={listWidth} filter={filter} onPress={pressModelRow}>
              {list}
            </Submenu>
            {effortShown && (
              <Submenu marks={{ "data-ouro-control": "model-picker", "data-ouro-part": "effort" }} label={effortLabel} value={effortShown.name} sheet={sheet} backLabel={backLabel} className={popupWidthClass}>
                <BaseMenu.RadioGroup
                  value={effortShown.value}
                  onValueChange={(next: string) => {
                    setOwnEffort(next);
                    onEffortChange?.(next);
                  }}
                >
                  {efforts.map(choice({ "data-ouro-control": "model-picker", "data-ouro-part": "effort-option" }))}
                </BaseMenu.RadioGroup>
              </Submenu>
            )}
            {contextShown && (
              <Submenu marks={{ "data-ouro-control": "model-picker", "data-ouro-part": "context-window" }} label={contextWindowLabel} value={contextShown.name} sheet={sheet} backLabel={backLabel} className={popupWidthClass}>
                <BaseMenu.RadioGroup
                  value={contextShown.value}
                  onValueChange={(next: string) => {
                    setOwnContext(next);
                    onContextWindowChange?.(next);
                  }}
                >
                  {windows.map(choice({ "data-ouro-control": "model-picker", "data-ouro-part": "context-window-option" }))}
                </BaseMenu.RadioGroup>
              </Submenu>
            )}
          </>
        ) : (
          list
        )}
      </Surface>
    </BaseMenu.Root>
  );
  return (
    <span ref={rootRef} data-slot="model-picker" data-ouro="model-picker" className={cn(fitClasses.root, className)}>
      <span data-slot="model-picker-sizer-least" aria-hidden="true" inert className={fitClasses.least}>
        <CopyButtons texts={least} mark={!!chosen?.mark} />
      </span>
      <FitSteps steps={steps} mark={!!chosen?.mark}>
        {reason.wrapped ? <Tooltip content={reason.reason}>{trigger}</Tooltip> : trigger}
        {reason.note}
      </FitSteps>
      <ReturnFocus.Provider value={returnTo.finalFocus}>{filter && !effortShown && !contextShown ? <BaseMenu.FilterProvider {...filter}>{menu}</BaseMenu.FilterProvider> : menu}</ReturnFocus.Provider>
    </span>
  );
}
