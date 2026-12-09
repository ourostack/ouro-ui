import type { ReactNode } from "react";

export { effortsOf, flattenModels, isModelGroup, matchesModel, markOf, fitClasses, triggerClass, chevronClass, popupWidthClass, listWidthClass, optionClass, optionNameClass, optionNoteClass, markClass, markedTextClass, searchClass, searchInputClass, emptyClass };
export type { ModelPickerModel, ModelPickerGroup, ModelPickerModels, ModelPickerEffort };

// Types, helpers and class strings for ModelPicker, apart from the component so its file exports only
// components and types (React Fast Refresh). Class strings are literal so the app's Tailwind finds them.

/** A reasoning effort a model offers, when its name is not the one ModelPicker gives its value: the `value` the app keeps and the `name` the picker shows. */
interface ModelPickerEffort {
  /** What `onEffortChange` receives: `"high"`. */
  value: string;
  /** What the picker shows: `"High"`. */
  name: string;
  /**
   * One word the button shows when it is too narrow for `name`: `"X-high"` for `"Extra high"`.
   * @default the first word of `name`
   */
  shortName?: string | undefined;
}

/** One model in the list. */
interface ModelPickerModel {
  /** What `onValueChange` receives when this model is chosen: `"claude-sonnet-5"`. */
  value: string;
  /** What the list and the button show: `"Claude Sonnet 5"`. */
  name: string;
  /**
   * What the button shows when it is too narrow for `name`: `"Sonnet"` for `"Claude Sonnet 5"`. The list
   * shows `name`, and screen readers hear `name` at every width. Without it the button shows `name` at
   * every width, so give one to a long name.
   * @claim "The list shows `name`, and screen readers hear `name` at every width" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > lists every model by its whole name, whatever its short one) verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > keeps every word of %s whole from 180 to 600 px, reading the same at every width)
   * @claim "Without it the button shows `name` at every width" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > shows a short form only where it differs, and uses an effort's own one word or its name's first)
   */
  shortName?: string | undefined;
  /** Not a field: the short form is `shortName`. */
  short?: { 'Use shortName': never } | undefined;
  /** Not a field: the short form is `shortName`. */
  abbreviation?: { 'Use shortName': never } | undefined;
  /**
   * Who makes the model: `"Anthropic"`. The row shows a small round mark with its first letter
   * before the name, and reads the name after it, so a search for the provider finds its models.
   * Pass it from your data: ModelPicker reads the provider from here alone.
   */
  provider?: string | undefined;
  /**
   * The app's own small mark for the row, such as a logo `<svg>`, drawn in the same round mark
   * instead of the provider's letter. It is hidden from screen readers, so name the
   * provider with `provider` too.
   */
  mark?: ReactNode;
  /** A short line under the name, on what the model is good for: `"Fast for everyday tasks"`. */
  description?: string | undefined;
  /** A short word at the end of the row: a cost multiplier (`"1x"`, `"0.33x"`) or `"Preview"`. */
  badge?: string | undefined;
  /**
   * Why the model can't be chosen now: `"Needs a Pro plan"`. The row shows it under the name,
   * where a touch reaches it too, and it can't be chosen.
   */
  disabledReason?: string | undefined;
  /**
   * The reasoning efforts the model offers, as the runtime names them: `["low", "medium", "high"]`.
   * While it is chosen, a second button beside it shows the effort and changes it. ModelPicker
   * shows `low`, `medium`, `high`, `xhigh` and `max` as Low, Medium, High, Extra high and Max, and
   * any other value with its first letter capitalized; give `{ value, name }` for a name of your
   * own, such as a translation.
   */
  efforts?: ReadonlyArray<string | ModelPickerEffort> | undefined;
  /** The effort the model runs at until the person picks one: one of `efforts`. @default the first of `efforts` */
  defaultEffort?: string | undefined;
}

/** Models under a heading, such as a provider or a tier: `{ label: "Premium", models: [...] }`. */
interface ModelPickerGroup {
  /** The heading, which also names the group for screen readers. */
  label: string;
  /** The models under it. */
  models: readonly ModelPickerModel[];
}

/** ModelPicker's `models`: models, groups of models, or both. */
type ModelPickerModels = ReadonlyArray<ModelPickerModel | ModelPickerGroup>;

/**
 * Whether an entry in `models` is a group.
 *
 * @internal
 */
function isModelGroup(entry: ModelPickerModel | ModelPickerGroup): entry is ModelPickerGroup {
  return "models" in entry;
}

/** The names ModelPicker gives the efforts runtimes name, and the one word for a narrow button where it is not the name. */
const effortWords: Readonly<Record<string, string>> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" };
const effortShortWords: Readonly<Record<string, string>> = { xhigh: "X-high" };

/**
 * A model's efforts as `{ value, name, shortName }`: a plain value takes its words, or its own value with the first
 * letter capitalized; a short name is the effort's own, else its name's first word.
 *
 * @internal
 */
function effortsOf(model: ModelPickerModel | undefined): Array<Required<ModelPickerEffort>> {
  return (model?.efforts ?? []).map((effort) => {
    if (typeof effort !== "string") return { ...effort, shortName: effort.shortName ?? effort.name.split(" ")[0]! };
    const own = effort.charAt(0).toUpperCase() + effort.slice(1);
    const name = effortWords[effort] ?? own;
    return { value: effort, name, shortName: effortShortWords[effort] ?? name };
  });
}

/**
 * The models, groups flattened, in list order.
 *
 * @internal
 */
function flattenModels(models: ModelPickerModels): ModelPickerModel[] {
  return models.flatMap((entry) => (isModelGroup(entry) ? [...entry.models] : [entry]));
}

/** Lowercase and without accents, so a search ignores both. */
// Stryker disable next-line MethodExpression: the search and the text fold alike, so upper case matches as lower case does.
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Whether a model matches a search: each word of the search is in its name, provider or
 * description, ignoring case and accents.
 *
 * @internal
 * @claim "each word of the search is in its name, provider or" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker search > finds models by each word of their name, provider or description, ignoring case and accents)
 */
function matchesModel(model: ModelPickerModel, query: string): boolean {
  // Stryker disable next-line StringLiteral: the space only keeps a word of the search from matching across two fields.
  const text = fold([model.name, model.provider, model.description].join(" "));
  // Stryker disable next-line Regex: one space or several, the words are the same (an empty one matches anything).
  return fold(query).split(/\s+/).every((word) => text.includes(word));
}

/**
 * The letter in a provider's mark: its first, capitalized (Anthropic A, Google G, xAI X, OpenAI O,
 * Microsoft M, Copilot C).
 *
 * @internal
 * @claim "The letter in a provider's mark" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker marks > marks each model with its provider's letter, hidden from screen readers, and reads the provider with the row)
 */
function markOf(provider: string): string {
  return provider.charAt(0).toUpperCase();
}

/**
 * The button: a quiet, borderless control as tall as a medium Button, a Composer's other actions, with a state
 * layer on hover and press, pressed while its list is open, and the 44px touch target on phones. It reuses
 * Button's class strings, so a page with Buttons already has their rules. Its height is one unprefixed
 * class that reads a variable, so an app's `h-*` replaces it.
 *
 * @internal
 * @claim "as tall as a medium Button, a Composer's other actions" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker > sits in a Composer's actions row at the height of its other actions)
 * @claim "the 44px touch target on phones" registry/ouro/components/ouro/model-picker/model-picker.touch.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.touch.test.tsx::gives its button a 44px target to a finger, and is 44px tall in a Composer)
 */
const triggerClass =
  "press relative isolate m-0 box-border inline-flex min-w-0 max-w-full shrink items-center gap-1 h-[max(var(--ouro-button-h),var(--ouro-size-6))] px-2 py-0 " +
  "[--ouro-button-h:calc(var(--spacing)*11)] sm:[--ouro-button-h:calc(var(--spacing)*9)] " +
  "rounded-ouro-control border border-solid [--ouro-bd:transparent] [--ouro-bg:transparent] bg-(--ouro-bg) state-layer " +
  "text-start text-sm leading-5 font-medium font-[inherit] whitespace-nowrap text-[color-mix(in_oklab,var(--muted-foreground)_80%,var(--foreground))] " +
  "cursor-pointer select-none touch-manipulation [-webkit-tap-highlight-color:transparent] " +
  "outline-ring outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid " +
  // Stryker disable next-line StringLiteral: a class string in a class position, which no test reads
  "not-data-disabled:not-active:pointer-fine:hover:[--ouro-state:var(--ouro-state-hover,8%)] not-data-disabled:active:[--ouro-state:var(--ouro-state-pressed,14%)] not-data-disabled:pointer-fine:hover:state-wash not-data-disabled:active:state-wash " +
  "aria-expanded:[--ouro-state:var(--ouro-state-pressed,14%)] aria-expanded:state-wash " +
  "motion-safe:not-data-disabled:active:scale-(--ouro-press-scale) " +
  "data-disabled:cursor-not-allowed data-disabled:opacity-50";

/**
 * The picker and the forms its buttons step down through. The picker fills the slot it sits in (`flex-1` in a row, or the
 * width of a block), and its buttons sit at the start of a CSS container as wide as the picker, so container queries on
 * that width choose each button's form and no script measures anything. With an effort button: the model's short name
 * below 18.5rem, the effort's one word below 13.5rem and the effort's meter below 12rem. Without one: the model's short
 * name below 11.5rem. A whole name or effort that gives way stays as screen-reader text, so it is the text that is read
 * at every width; a short form is drawn from its `data-short`, so it is no text of the button's.
 *
 * A container takes no width from its content, so an invisible sizer beside it gives the picker the widths a parent that
 * sizes to its content reads (a Composer's actions row): its smallest form, short name and meter, as the least it can be
 * squeezed to, and the width at which its fullest form shows as the most it asks for.
 *
 * @internal
 * @claim "The picker fills the slot it sits in" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > fills the slot it sits in, with its buttons at the start)
 * @claim "With an effort button: the model's short" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > steps down through its forms as it narrows, and shows each at the widths it fits)
 * @claim "A whole name or effort that gives way stays as screen-reader text" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > keeps every word of %s whole from 180 to 600 px, reading the same at every width)
 * @claim "Without one: the model's short" registry/ouro/components/ouro/model-picker/model-picker-styles.ts verify:fileLine(registry/ouro/components/ouro/model-picker/model-picker-styles.ts, /plain: \{ full: "@max-\[11\.5rem\]:sr-only", short: "hidden @max-\[11\.5rem\]:block" \}/)
 * @claim "an invisible sizer beside it gives the picker the widths a parent that sizes to its content reads" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > shares a Composer's row with the text, stepping down there, and wraps under it only when its smallest form can't fit)
 */
const fitClasses = {
  root: "grid flex-1 items-center",
  // At the start of the slot, or where a parent asks: a Composer's actions put them at the end, beside its send button.
  buttons: "@container col-start-1 row-start-1 flex min-w-0 items-center gap-0.5 [justify-content:var(--ouro-model-picker-align,flex-start)]",
  sizer: "invisible col-start-1 row-start-1 h-0",
  // The least: the short name's button and the meter's, as wide as the buttons draw them.
  smallest: "flex gap-0.5 text-sm font-medium whitespace-nowrap",
  sizerButton: "flex items-center gap-1 border border-solid border-transparent px-2",
  sizerIcon: "size-ouro-4 shrink-0",
  // The most: the width at which the fullest form shows, in four parts that wrap, so it asks that much at most and no
  // more than a quarter of it at least.
  widest: { effort: "flex flex-wrap *:w-[4.625rem]", plain: "flex flex-wrap *:w-[2.875rem]" },
  name: {
    effort: { full: "@max-[18.5rem]:sr-only", short: "hidden @max-[18.5rem]:block" },
    plain: { full: "@max-[11.5rem]:sr-only", short: "hidden @max-[11.5rem]:block" },
  },
  effort: {
    full: "@max-[13.5rem]:sr-only",
    word: "hidden @max-[13.5rem]:@min-[12rem]:block",
    only: "@max-[12rem]:sr-only",
    meter: "hidden size-ouro-4 shrink-0 @max-[12rem]:block",
  },
  short: "after:content-[attr(data-short)]",
  forms: "flex min-w-0 items-center whitespace-nowrap",
} as const;


/**
 * The chevron after the name, in the muted foreground.
 *
 * @internal
 */
const chevronClass = "size-ouro-4 shrink-0 text-muted-foreground";

// Out of a sheet, the list is as wide as its widest row, so a name, its line and its badge fit, up to
// 22rem or the room there is; a sheet takes no width of its own and spans the screen.
const popupWidthClass = "w-max max-w-[min(22rem,var(--available-width))]";

// The model list keeps one width as a search filters its rows, so it never jumps: 22rem, or the room there is.
const listWidthClass = "w-[22rem] max-w-(--available-width)";

/**
 * A model's row: Select's option, with the name (and the badge at its end) over its line, beside the check
 * mark. At a compact `--spacing` a row stays at least 32px tall, taller than its check mark.
 *
 * @internal
 * @claim "At a compact `--spacing` a row stays at least 32px tall" test/conformance/density.test.tsx verify:testExists(test/conformance/density.test.tsx::density > $id keeps its icons' sizes at a compact --spacing, and a control a little taller than its icon) verify:fileLine(registry/ouro/theme/ouro-base.css, /--ouro-size-8:\s2rem;/)
 */
const optionClass = "items-start pointer-fine:min-h-ouro-8";

/**
 * A row's name.
 *
 * @internal
 */
const optionNameClass = "min-w-0 flex-1 truncate font-medium";

/**
 * A row's second line: its description, or the reason it can't be chosen. Muted text on the
 * highlighted row's accent mixes 20% toward the foreground, as on any muted surface.
 *
 * @internal
 * @claim "mixes 20% toward the foreground" registry/ouro/components/ouro/model-picker/model-picker-styles.ts verify:fileLine(registry/ouro/components/ouro/model-picker/model-picker-styles.ts, /const optionNoteClass = .*var\(--muted-foreground\)_80%,var\(--foreground\)/)
 */
const optionNoteClass = "block text-xs leading-4 text-[color-mix(in_oklab,var(--muted-foreground)_80%,var(--foreground))]";

/**
 * A row's text beside a mark: the mark in its own column, centred on the name's line, with the line
 * under the name.
 *
 * @internal
 */
const markedTextClass = "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2";

/**
 * A model's mark: a 20px circle on the muted surface, with the provider's letter in the muted
 * foreground mixed 20% toward the foreground, or the app's own small image.
 *
 * @internal
 * @claim "A model's mark: a 20px circle" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker marks > draws the mark as a small circle from the theme, or the app's own image in it)
 */
const markClass =
  "inline-flex size-ouro-5 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted " +
  "text-[10px] leading-none font-semibold text-[color-mix(in_oklab,var(--muted-foreground)_80%,var(--foreground))]";

/**
 * The search box at the top of the model list: Field's control look, 44px tall with a 16px font on
 * phones and 36px from `sm` with a fine pointer, outlined while its input has keyboard focus.
 *
 * @internal
 * @claim "44px tall with a 16px font on" registry/ouro/components/ouro/model-picker/model-picker.touch.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.touch.test.tsx::puts the search at the top of the sheet, 44px tall with 16px text, and leaves the keyboard down until it is tapped)
 */
const searchClass =
  "m-0 mb-1 box-border flex shrink-0 items-center gap-2 h-ouro-11 sm:pointer-fine:h-9 px-2.5 " +
  "rounded-ouro-control-md border border-solid border-input bg-transparent dark:bg-input/30 text-base sm:pointer-fine:text-sm text-foreground cursor-text " +
  "outline-ring outline-offset-1 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-solid";

/**
 * The search input inside its box.
 *
 * @internal
 */
const searchInputClass =
  "m-0 box-border h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-[length:inherit] text-inherit font-[inherit] outline-none placeholder:text-muted-foreground";

/**
 * The line shown when the search matches nothing.
 *
 * @internal
 */
const emptyClass = "box-border px-3 py-2 text-sm leading-5 text-muted-foreground empty:hidden";
