import type { ReactNode } from "react";

export { effortsOf, contextWindowsOf, flattenModels, isModelGroup, matchesModel, markOf, fitClasses, triggerClass, chevronClass, popupWidthClass, listWidthClass, menuWidthClass, rowClass, rowValueClass, effortClass, optionClass, optionNameClass, optionNoteClass, markClass, ownMarkClass, markedTextClass, badgeClass, separatorClass, choiceClass, surfaceClass, searchClass, searchInputClass, emptyClass, footerClass };
export type { ModelPickerModel, ModelPickerGroup, ModelPickerModels, ModelPickerEffort, ModelPickerContextWindow };

// Types, helpers and class strings for ModelPicker, apart from the component so its file exports only
// components and types (React Fast Refresh). Class strings are literal so the app's Tailwind finds them.

/** A reasoning effort a model offers, when its name is not the one ModelPicker gives its value: the `value` the app keeps and the `name` the picker shows. */
interface ModelPickerEffort {
  /** What `onEffortChange` receives: `"high"`. */
  value: string;
  /** What the picker shows: `"High"`. */
  name: string;
}

/** A context window a model offers: the `value` the app keeps and the `name` the picker shows, such as `"1M"`. */
interface ModelPickerContextWindow {
  /** What `onContextWindowChange` receives: `"long"`. */
  value: string;
  /** What the picker shows: `"1M"`. */
  name: string;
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
   * The app's own small mark for the model, such as a logo `<svg>`, drawn bare at the mark's place
   * instead of the provider's letter in its circle, on the model's row and before its name on the button. It is
   * hidden from screen readers, so name the provider with `provider` too.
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
   * While it is chosen, the button shows the effort after the name, and the menu's Effort row changes it. ModelPicker
   * shows `low`, `medium`, `high`, `xhigh` and `max` as Low, Medium, High, Extra High and Max, and
   * any other value with its first letter capitalized; give `{ value, name }` for a name of your
   * own, such as a translation.
   */
  efforts?: ReadonlyArray<string | ModelPickerEffort> | undefined;
  /** The effort the model runs at until the person picks one: one of `efforts`. @default the first of `efforts` */
  defaultEffort?: string | undefined;
  /**
   * The context windows the model offers, smallest first: `[{ value: "standard", name: "200K" }, { value: "long", name: "1M" }]`,
   * or names alone, `["200K", "1M"]`. While it is chosen, the menu's Context window row shows the window and changes it.
   */
  contextWindows?: ReadonlyArray<string | ModelPickerContextWindow> | undefined;
  /** The context window the model runs with until the person picks one: one of `contextWindows`. @default the first of `contextWindows` */
  defaultContextWindow?: string | undefined;
  /**
   * Lists the model under the More models row at the end of the list instead of in the list itself: for the models
   * people seldom pick. A search finds it either way, and the chosen model stays in the list.
   */
  more?: boolean | undefined;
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

/** The names ModelPicker gives the efforts runtimes name. */
const effortWords: Readonly<Record<string, string>> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra High", max: "Max" };

/**
 * A model's efforts as `{ value, name }`: a plain value takes its words, or its own value with the first letter
 * capitalized.
 *
 * @internal
 */
function effortsOf(model: ModelPickerModel | undefined): ModelPickerEffort[] {
  return (model?.efforts ?? []).map((effort) => {
    if (typeof effort !== "string") return effort;
    return { value: effort, name: effortWords[effort] ?? effort.charAt(0).toUpperCase() + effort.slice(1) };
  });
}

/**
 * A model's context windows as `{ value, name }`: a plain name is its own value.
 *
 * @internal
 */
function contextWindowsOf(model: ModelPickerModel | undefined): ModelPickerContextWindow[] {
  return (model?.contextWindows ?? []).map((window) => (typeof window === "string" ? { value: window, name: window } : window));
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
 * The button: soft filled, with no border and no chevron, and rounded on the sm step, so it is never a capsule. It is
 * 28px tall with small text for a fine pointer from `sm`, the name in the foreground and the effort muted after it,
 * with a state layer on hover and press, and the 44px touch target on phones. It reuses Button's class strings, so a
 * page with Buttons already has their rules. Its height is one unprefixed class that reads a variable, so an app's
 * `h-*` replaces it.
 *
 * @internal
 * @claim "the 44px touch target on phones" registry/ouro/components/ouro/model-picker/model-picker.touch.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.touch.test.tsx::gives its button a 44px target to a finger, and is 44px tall in a Composer)
 */
const triggerClass =
  "press relative isolate m-0 box-border inline-flex shrink-0 items-center gap-1.5 h-[max(var(--ouro-button-h),var(--ouro-size-6))] px-2 py-0 " +
  "[--ouro-button-h:calc(var(--spacing)*11)] sm:pointer-fine:[--ouro-button-h:calc(var(--spacing)*7)] " +
  "rounded-ouro-sm border border-solid [--ouro-bd:transparent] [--ouro-bg:color-mix(in_oklab,var(--muted)_70%,transparent)] bg-(--ouro-bg) state-layer " +
  "text-start text-sm sm:pointer-fine:text-xs leading-5 font-normal font-[inherit] whitespace-nowrap text-foreground " +
  "cursor-pointer select-none touch-manipulation [-webkit-tap-highlight-color:transparent] " +
  "outline-ring outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid " +
  // Stryker disable next-line StringLiteral: a class string in a class position, which no test reads
  "not-data-disabled:not-active:pointer-fine:hover:[--ouro-state:var(--ouro-state-hover,8%)] not-data-disabled:active:[--ouro-state:var(--ouro-state-pressed,14%)] not-data-disabled:pointer-fine:hover:state-wash not-data-disabled:active:state-wash " +
  "motion-safe:not-data-disabled:active:scale-(--ouro-press-scale) " +
  "data-disabled:cursor-not-allowed data-disabled:opacity-50";

/**
 * The picker and the forms its button steps down through: the whole name and the effort, then the whole name alone,
 * then the model's short name, the mark kept throughout, and last, for a model with its own mark, the mark alone.
 * Each step shows when the step before it doesn't fit, judged against the button's own width, so no width is fixed and
 * no script measures anything.
 *
 * Each step is a row of the picker's width that holds an invisible copy of that step's button and a room before it.
 * While the copy fits, the room gets a thousandth of the row's spare width, under 4px; once it doesn't, the row breaks
 * before the copy and the room gets the whole row. The room is a CSS container, and container queries on its width
 * choose the forms. A room that has the row holds the next step's row, so each step is judged at the picker's full
 * width; a room under 4px means its step fits, and so do the smaller ones inside it.
 *
 * The picker asks a parent that sizes to its content for the width of its whole forms, and can be squeezed to its
 * smallest form, from an invisible copy of that form. Squeezed below it, the button keeps that form.
 *
 * @internal
 * @claim "Each step is a row of the picker's width that holds an invisible copy" registry/ouro/components/ouro/model-picker/model-picker-styles.ts verify:fileLine(registry/ouro/components/ouro/model-picker/model-picker-styles.ts, /copy: "invisible flex h-0 min-w-0 grow-\[999\]/) verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > steps down through its forms as it narrows, and shows each at the widths it fits)
 * @claim "While the copy fits, the room gets a thousandth of the row's spare width, under 4px" registry/ouro/components/ouro/model-picker/model-picker-styles.ts verify:fileLine(registry/ouro/components/ouro/model-picker/model-picker-styles.ts, /copy: "invisible flex h-0 min-w-0 grow-\[999\]/) verify:fileLine(registry/ouro/components/ouro/model-picker/model-picker-styles.ts, /effort: "@min-\[4px\]\/fit0:sr-only"/) verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > steps down through its forms as it narrows, and shows each at the widths it fits)
 * @claim "A room that has the row holds the next step's row" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > steps down through its forms as it narrows, and shows each at the widths it fits)
 * @claim "Each step shows when the step before it doesn't fit, judged against the button's own width" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > steps down through its forms as it narrows, and shows each at the widths it fits)
 * @claim "The picker asks a parent that sizes to its content for the width of its whole forms" registry/ouro/components/ouro/model-picker/model-picker.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > asks a parent that sizes to its content for its smallest form at least, and its whole forms at most)
 */
const fitClasses = {
  root: "flex min-w-0 flex-1 flex-col",
  // A step's row: its room, then its copy, which goes to a line of its own when it doesn't fit. A Composer's actions
  // reverse it, so the buttons sit at the end, beside the send button.
  row: "flex min-w-0 flex-1 flex-wrap",
  room: ["@container/fit0 flex min-w-0 basis-0 grow", "@container/fit1 flex min-w-0 basis-0 grow", "@container/fit2 flex min-w-0 basis-0 grow"],
  // A copy may break anywhere, between its mark and words too, so it asks a parent for no more than the least copy does.
  copy: "invisible flex h-0 min-w-0 grow-[999] flex-wrap gap-0.5 overflow-hidden wrap-anywhere",
  // The button, at the start of the room or at its end. Its rooms choose its width, so it asks a parent for none: the
  // picker's least is its least form's, whichever form it shows.
  buttons: "flex min-w-0 flex-1 items-center contain-inline-size",
  // The least width a parent that sizes the picker to its content reads; in a narrower slot it is clipped, unseen.
  least: "invisible flex h-0 gap-0.5 overflow-hidden whitespace-nowrap",
  copyButton: "inline-flex flex-wrap items-center gap-1.5 border border-solid border-transparent px-2 text-sm sm:pointer-fine:text-xs leading-5 font-normal",
  name: { full: "@min-[4px]/fit1:sr-only", short: "hidden @min-[4px]/fit1:block" },
  effort: "@min-[4px]/fit0:sr-only",
  markOnly: "@min-[4px]/fit2:sr-only",
  short: "after:content-[attr(data-short)]",
  forms: "flex min-w-0 items-center whitespace-nowrap",
} as const;


/**
 * The chevron at the end of a row that opens a menu, in the muted foreground.
 *
 * @internal
 */
const chevronClass = "size-ouro-4 shrink-0 text-muted-foreground";

// Out of a sheet, the list is as wide as its widest row, so a name, its line and its badge fit, up to
// 22rem or the room there is; a sheet takes no width of its own and spans the screen.
const popupWidthClass = "w-max max-w-[min(22rem,var(--available-width))]";

// The model list keeps one width as a search filters its rows, so it never jumps: 18rem, or the room there is.
const listWidthClass = "w-72 max-w-(--available-width)";

// The first menu, of what the picker chooses, is as wide as its widest row, from 15rem up to 20rem or the room there is.
const menuWidthClass = "w-max min-w-60 max-w-[min(20rem,var(--available-width))]";

/**
 * A row of the first menu: what it chooses, its choice now at the end, muted, and a chevron to the menu it opens, which
 * stays highlighted while that menu is open. Its highlight rounds inside the menu's corner, the menu's radius less its
 * padding (rounded-ouro-inner), so the two curves share a centre.
 *
 * @internal
 */
const rowClass =
  "relative box-border flex min-h-ouro-11 cursor-default items-center gap-2 rounded-ouro-inner px-2 py-1 " +
  "text-base leading-5 outline-none select-none pointer-fine:min-h-7 sm:pointer-fine:text-sm " +
  "[-webkit-tap-highlight-color:transparent] data-highlighted:bg-accent data-highlighted:text-accent-foreground data-popup-open:bg-accent " +
  "forced-colors:data-highlighted:bg-[Highlight] forced-colors:data-highlighted:text-[HighlightText] forced-colors:data-popup-open:bg-[Highlight] " +
  "not-data-disabled:active:bg-accent data-disabled:opacity-50";

/**
 * A row to choose, with its check mark in the first column: a model, an effort or a context window. Rounded as the
 * first menu's rows are.
 *
 * @internal
 */
const choiceClass =
  "relative box-border grid min-h-ouro-11 cursor-default grid-cols-[1rem_1fr] items-center gap-2 rounded-ouro-inner px-2 py-1 " +
  "text-base leading-5 outline-none select-none pointer-fine:min-h-7 sm:pointer-fine:text-sm scroll-my-1 " +
  "[-webkit-tap-highlight-color:transparent] data-highlighted:bg-accent data-highlighted:text-accent-foreground data-popup-open:bg-accent " +
  "forced-colors:data-highlighted:bg-[Highlight] forced-colors:data-highlighted:text-[HighlightText] " +
  "not-data-disabled:active:bg-accent data-disabled:opacity-50 [&_svg]:size-ouro-4";

/**
 * The picker's menus: a white surface with corners on the md step, a hairline ring and a soft shadow. Its rows round
 * concentrically inside it, the md step less its 4px padding. It opens instantly and closes with a quick scale and fade toward
 * its button or row; reduced motion keeps only the fade.
 *
 * @internal
 */
const surfaceClass =
  "box-border flex max-h-(--available-height) flex-col overflow-hidden p-1 outline-none " +
  "[--ouro-fr:var(--radius-ouro-md)] [--ouro-fi:calc(var(--spacing)*1)] rounded-ouro-md " +
  "bg-popover text-popover-foreground [--ouro-scroller-surface:var(--popover)] ring-1 ring-border/60 shadow-(--shadow-lg) forced-colors:border forced-colors:border-solid " +
  "origin-(--transform-origin) [transition:transform_var(--ouro-duration-fast)_var(--ouro-ease-out),opacity_var(--ouro-duration-fast)_var(--ouro-ease-out)] " +
  "data-ending-style:[transform:scale(0.96)] data-ending-style:opacity-0 " +
  "motion-reduce:[transition:opacity_var(--ouro-duration-fast)_var(--ouro-ease-out)] motion-reduce:data-ending-style:[transform:none] data-instant:[transition:none]";

/**
 * A row's choice now, after its label: muted, and cut short with an ellipsis only when the menu is at its widest.
 *
 * @internal
 */
const rowValueClass = "ms-auto min-w-0 truncate text-muted-foreground";

/**
 * The effort on the button, after the model's name: muted and in the regular weight, so the name leads.
 *
 * @internal
 */
const effortClass = "font-normal text-muted-foreground";

/**
 * A hairline between the list and its More models row.
 *
 * @internal
 */
const separatorClass = "mx-2 my-1 h-px shrink-0 border-0 bg-border/40";

/**
 * A model's badge after its name, such as a discount: small, muted words on the muted surface, so the name leads.
 *
 * @internal
 */
const badgeClass = "inline-flex h-4 shrink-0 items-center rounded-ouro-sm bg-muted px-1 text-xs leading-none whitespace-nowrap text-muted-foreground";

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
const optionNameClass = "min-w-0 truncate";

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
 * The app's own mark, at the letter's place, drawn bare at 14px.
 *
 * @internal
 */
const ownMarkClass = "inline-flex size-3.5 shrink-0 items-center justify-center [&>svg]:size-full";

/**
 * The search at the top of the model list: no box, only a hairline under it across the menu, 44px tall with a 16px
 * font on phones and 36px from `sm` with a fine pointer. Focus stays in it while the arrow keys move through the models.
 *
 * @internal
 * @claim "44px tall with a 16px font on" registry/ouro/components/ouro/model-picker/model-picker.touch.test.tsx verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.touch.test.tsx::puts the search at the top of the sheet, 44px tall with 16px text, and leaves the keyboard down until it is tapped)
 */
const searchClass =
  "-mx-1 -mt-1 mb-1 in-data-[ouro-presentation=sheet]:mx-0 in-data-[ouro-presentation=sheet]:mt-0 box-border flex shrink-0 items-center h-ouro-11 sm:pointer-fine:h-9 px-3 " +
  "border-0 border-b border-solid border-border/70 bg-transparent text-base sm:pointer-fine:text-sm text-foreground cursor-text";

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

/**
 * The app's line under the model list: small muted text, read-only, set off from the rows by a rule.
 *
 * @internal
 */
const footerClass = "m-0 mt-1 box-border shrink-0 border-0 border-t border-solid border-border px-3 py-2 text-xs leading-4 text-muted-foreground";
