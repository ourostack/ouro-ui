export { effortsOf, flattenModels, isModelGroup, triggerClass, chevronClass, popupWidthClass, optionClass, optionNameClass, optionNoteClass };
export type { ModelPickerModel, ModelPickerGroup, ModelPickerModels, ModelPickerEffort };

// Types, helpers and class strings for ModelPicker, apart from the component so its file exports only
// components and types (React Fast Refresh). Class strings are literal so the app's Tailwind finds them.

/** A reasoning effort a model offers, when its name is not the one ModelPicker gives its value: the `value` the app keeps and the `name` the picker shows. */
interface ModelPickerEffort {
  /** What `onEffortChange` receives: `"high"`. */
  value: string;
  /** What the picker shows: `"High"`. */
  name: string;
}

/** One model in the list. */
interface ModelPickerModel {
  /** What `onValueChange` receives when this model is chosen: `"claude-sonnet-5"`. */
  value: string;
  /** What the list and the button show: `"Claude Sonnet 5"`. */
  name: string;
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

/** The names ModelPicker gives the efforts runtimes name. */
const effortWords: Readonly<Record<string, string>> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" };

/**
 * A model's efforts as `{ value, name }`: a plain value takes its word, or its own value with the first letter capitalized.
 *
 * @internal
 */
function effortsOf(model: ModelPickerModel | undefined): ModelPickerEffort[] {
  return (model?.efforts ?? []).map((effort) =>
    typeof effort === "string" ? { value: effort, name: effortWords[effort] ?? effort.charAt(0).toUpperCase() + effort.slice(1) } : effort,
  );
}

/**
 * The models, groups flattened, in list order.
 *
 * @internal
 */
function flattenModels(models: ModelPickerModels): ModelPickerModel[] {
  return models.flatMap((entry) => (isModelGroup(entry) ? [...entry.models] : [entry]));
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
 * The chevron after the name, in the muted foreground.
 *
 * @internal
 */
const chevronClass = "size-ouro-4 shrink-0 text-muted-foreground";

/**
 * Out of a sheet, the list is as wide as its widest row, so a name, its line and its badge fit, up to
 * 22rem or the room there is; a sheet takes no width of its own and spans the screen.
 *
 * @internal
 */
const popupWidthClass = "w-max max-w-[min(22rem,var(--available-width))]";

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
