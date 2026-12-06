export { WARN_AT, FULL_AT, levelFor, percentOf, tokensText, valueTextOf, rootClass, ringClass, percentClass, levelText, levelStroke, barClass, barFillClass, rowsClass };
export type { ContextMeterLevel, ContextMeterPart };

// Thresholds, words and class strings for ContextMeter, apart from the component so its file exports only
// components and types (React Fast Refresh). Class strings are literal so the app's Tailwind finds them.

/** One part of what fills the window: `{ label: "Tools", tokens: 12000 }`. */
interface ContextMeterPart {
  /** What it is, in the app's words: `"System"`, `"Messages"`, `"Tools"`, `"Files"`. */
  label: string;
  /** How many tokens it takes. */
  tokens: number;
}

/**
 * How full the window is: `calm` below 80%, `warning` from 80%, `full` from 95%.
 *
 * @claim "`calm` below 80%, `warning` from 80%, `full` from 95%" registry/ouro/components/ouro/context-meter/context-meter.test.tsx verify:testExists(registry/ouro/components/ouro/context-meter/context-meter.test.tsx::ContextMeter > at %i of 200K tokens it is %s, showing %s, by the percentage it shows)
 */
type ContextMeterLevel = "calm" | "warning" | "full";

/**
 * The share of the window at which the meter turns to the warning tone and shows its percentage.
 *
 * @internal
 */
const WARN_AT = 0.8;

/**
 * The share at which it turns destructive: the window is nearly full.
 *
 * @internal
 */
const FULL_AT = 0.95;

/**
 * The level for a share of the window.
 *
 * @internal
 */
function levelFor(share: number): ContextMeterLevel {
  return share >= FULL_AT ? "full" : share >= WARN_AT ? "warning" : "calm";
}

/**
 * The share used as a whole percentage, from 0 to 100: use past the window reads 100.
 *
 * @internal
 * @claim "use past the window reads 100" registry/ouro/components/ouro/context-meter/context-meter.test.tsx verify:testExists(registry/ouro/components/ouro/context-meter/context-meter.test.tsx::ContextMeter > reads past the limit as full, and keeps the real count in words)
 */
function percentOf(used: number, limit: number): number {
  return Math.min(100, Math.max(0, Math.round((used / limit) * 100)));
}

/**
 * A token count in the reader's compact notation, with `~` or "about " before it for an estimate.
 *
 * @internal
 */
function tokensText(tokens: number, locale: string | undefined, estimated: "~" | "about " | ""): string {
  return `${estimated}${new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(Math.max(0, tokens))}`;
}

/**
 * The meter's value in words, as screen readers hear it and the details show it: "48K of 200K tokens (24%)",
 * with "about" and "estimated" for an estimate.
 *
 * @internal
 */
function valueTextOf(used: number, limit: number, estimated: boolean, locale: string | undefined, spoken: boolean): string {
  const mark = estimated ? (spoken ? "about " : "~") : "";
  const text = `${tokensText(used, locale, mark)} of ${tokensText(limit, locale, "")} tokens (${percentOf(used, limit)}%)`;
  return estimated ? `${text}, estimated` : text;
}

/**
 * The root: the meter and the button that opens its details, in a line.
 *
 * @internal
 */
const rootClass = "relative inline-flex min-w-0 shrink-0 items-center";

/**
 * The ring: a small circle drawn in the level's colour over a faint track.
 *
 * @internal
 */
const ringClass = "size-ouro-4 shrink-0 -rotate-90 rtl:scale-x-[-1]";

/**
 * The percentage beside the ring once the window is 80% full.
 *
 * @internal
 * @claim "once the window is 80% full" registry/ouro/components/ouro/context-meter/context-meter.test.tsx verify:testExists(registry/ouro/components/ouro/context-meter/context-meter.test.tsx::ContextMeter > at %i of 200K tokens it is %s, showing %s, by the percentage it shows)
 */
const percentClass = "text-xs leading-4 font-medium tabular-nums";

/**
 * The level's text colour: the muted foreground while calm, then the tone mixed 20% toward the
 * foreground, as `variant="soft"` text is, so it keeps 4.5:1 under shadcn's stock values too.
 *
 * @internal
 * @claim "the tone mixed 20% toward the foreground" registry/ouro/components/ouro/context-meter/context-meter-styles.ts verify:fileLine(registry/ouro/components/ouro/context-meter/context-meter-styles.ts, /var\(--warning\)_80%,var\(--foreground\)/)
 * @claim "so it keeps 4.5:1 under shadcn's stock values too" test/stock-theme.test.tsx verify:fileLine(test/stock-theme.test.tsx, /4\.5/)
 */
const levelText: Readonly<Record<ContextMeterLevel, string>> = {
  calm: "text-muted-foreground",
  warning: "text-[color-mix(in_oklab,var(--warning)_80%,var(--foreground))]",
  full: "text-[color-mix(in_oklab,var(--destructive)_80%,var(--foreground))]",
};

/**
 * The ring's and the bar's fill: the muted foreground while calm, then the tone itself.
 *
 * @internal
 */
const levelStroke: Readonly<Record<ContextMeterLevel, string>> = {
  calm: "stroke-muted-foreground bg-muted-foreground",
  warning: "stroke-warning bg-warning",
  full: "stroke-destructive bg-destructive",
};

/**
 * The details' bar: a thin track with the used share filled from the start edge.
 *
 * @internal
 */
const barClass = "relative block h-1.5 w-full overflow-hidden rounded-full bg-muted forced-colors:border forced-colors:border-solid forced-colors:border-[CanvasText]";

/**
 * The bar's fill.
 *
 * @internal
 */
const barFillClass = "absolute inset-y-0 start-0 block rounded-full forced-colors:bg-[Highlight]";

/**
 * The breakdown: a label and its tokens per line.
 *
 * @internal
 */
const rowsClass = "m-0 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-sm [&_dd]:m-0 [&_dd]:text-end [&_dd]:tabular-nums [&_dt]:text-muted-foreground";
