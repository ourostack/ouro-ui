"use client";

import { Meter } from "@base-ui/react/meter";
import { useId, useSyncExternalStore, type JSX, type Ref } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import {
  barClass,
  barFillClass,
  levelFor,
  levelStroke,
  levelText,
  percentClass,
  percentOf,
  ringClass,
  rootClass,
  rowsClass,
  tokensText,
  valueTextOf,
  type ContextMeterPart,
} from "@/registry/ouro/components/ouro/context-meter/context-meter-styles";
import { Popover } from "@/registry/ouro/components/ouro/popover/popover";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

export type { ContextMeterLevel, ContextMeterPart } from "@/registry/ouro/components/ouro/context-meter/context-meter-styles";

/** Props for {@link ContextMeter}. */
export interface ContextMeterProps {
  /** Tokens the conversation takes in the model's context window now. */
  used: number;
  /** The model's context window, in tokens: `200000`. While it is unknown, don't render the meter. */
  limit: number;
  /** What the meter measures, read as its name and shown over its details. @default "Context window" */
  label?: string | undefined;
  /**
   * The counts are an estimate, as from the conversation's length in characters, not the count the
   * model reported: the numbers show with `~` (read as "about") and the details say "estimated".
   */
  estimated?: boolean | undefined;
  /**
   * What fills the window, in the details under the total: `[{ label: "Tools", tokens: 12000 }]`,
   * in the app's words (system, messages, tools, files).
   */
  breakdown?: readonly ContextMeterPart[] | undefined;
  /** Layout only: margins, grid placement (`ms-1`). Appearance classes warn in development. */
  className?: string | undefined;
  /** The button that opens the details. */
  ref?: Ref<HTMLButtonElement> | undefined;

  /** Not a prop. The tokens in use are `used`: `<ContextMeter used={48000} limit={200000} />`. */
  value?: { 'Use used={48000} limit={200000}': never };
  /** Not a prop. The window's size is `limit`: `<ContextMeter used={48000} limit={200000} />`. */
  max?: { 'Use limit={200000}': never };
  /** Not a prop. The window's size is `limit`: `<ContextMeter used={48000} limit={200000} />`. */
  contextWindow?: { 'Use limit={contextWindow}': never };
  /** Not a prop. An estimate is `estimated`: `<ContextMeter used={estimate} limit={200000} estimated />`. */
  estimate?: { 'Use <ContextMeter estimated>': never };
}

/** An empty subscription: here `useSyncExternalStore` only tells the server and hydration apart from the browser. */
// Stryker disable next-line ArrowFunction: React takes an unsubscribe of undefined as none, and this store never changes.
const noSubscription = () => () => {};

/** The ring: a faint track and the used share drawn round it from the top. */
function Ring({ percent, stroke }: { percent: number; stroke: string }): JSX.Element {
  return (
    <svg data-slot="context-meter-ring" aria-hidden="true" viewBox="0 0 16 16" fill="none" strokeWidth="2.5" className={ringClass}>
      <circle data-slot="context-meter-ring-track" cx="8" cy="8" r="6" className="stroke-current opacity-20 forced-colors:stroke-[GrayText] forced-colors:opacity-100" />
      {percent > 0 && <circle data-slot="context-meter-ring-indicator" data-ouro-context-meter-arc="" cx="8" cy="8" r="6" pathLength={100} strokeDasharray={`${percent} 100`} strokeLinecap="round" className={cn(stroke, "forced-colors:stroke-[CanvasText]")} />}
    </svg>
  );
}

/**
 * How much of the model's context window an agent's conversation takes, in the actions row of a
 * `Composer`: a small ring that fills as the conversation grows. It stays quiet until it matters:
 * below 80% it is a muted ring with no number; from 80% it turns to the warning tone and shows
 * its percentage, and from 95% the destructive tone. A press, or Enter on it, opens its details:
 * "48K of 200K tokens (24%)", a bar, and what fills the window when `breakdown` is given. Pass
 * `estimated` when the counts are an estimate: they show with `~`, are read as "about" and the
 * details say "estimated".
 *
 * It is a `meter` named by its `label`, from 0 to `limit`, with the same words as its value text,
 * so a screen reader hears it without opening anything. Token counts show in the reader's locale
 * once the page has hydrated, and in en-US in the server's HTML.
 *
 * Use `Progress` instead for work that finishes, and `LevelMeter` for a live microphone level.
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/context-meter
 * @claim "below 80% it is a muted ring with no number" registry/ouro/components/ouro/context-meter/context-meter.test.tsx verify:testExists(registry/ouro/components/ouro/context-meter/context-meter.test.tsx::ContextMeter > is a quiet ring with no number while the window is under 80% full, drawn to the share used)
 * @claim "from 80% it turns to the warning tone and shows its percentage" registry/ouro/components/ouro/context-meter/context-meter.test.tsx verify:testExists(registry/ouro/components/ouro/context-meter/context-meter.test.tsx::ContextMeter > at %i of 200K tokens it is %s, showing %s, by the percentage it shows)
 * @claim "from 95% the destructive tone" registry/ouro/components/ouro/context-meter/context-meter.test.tsx verify:testExists(registry/ouro/components/ouro/context-meter/context-meter.test.tsx::ContextMeter > turns to the warning tone from 80%, and the destructive tone from 95%)
 * @claim "A press, or Enter on it, opens its details" registry/ouro/components/ouro/context-meter/context-meter.test.tsx verify:testExists(registry/ouro/components/ouro/context-meter/context-meter.test.tsx::ContextMeter > opens its details on a press: the tokens, the share, a bar and what fills the window)
 * @claim "A press, or Enter on it, opens its details" registry/ouro/components/ouro/context-meter/context-meter.test.tsx verify:testExists(registry/ouro/components/ouro/context-meter/context-meter.test.tsx::ContextMeter > opens its details on Enter, and Escape closes them back to the button)
 * @claim "they show with `~`" registry/ouro/components/ouro/context-meter/context-meter.test.tsx verify:testExists(registry/ouro/components/ouro/context-meter/context-meter.test.tsx::ContextMeter > marks an estimate: ~ on the screen, about and estimated for a screen reader)
 * @claim "It is a `meter` named by its `label`, from 0 to `limit`" registry/ouro/components/ouro/context-meter/context-meter.test.tsx verify:testExists(registry/ouro/components/ouro/context-meter/context-meter.test.tsx::ContextMeter > is a meter named by its label, from 0 to the limit, with the tokens and the share as its value text)
 * @claim "in en-US in the server's HTML" registry/ouro/components/ouro/context-meter/context-meter.test.tsx verify:testExists(registry/ouro/components/ouro/context-meter/context-meter.test.tsx::ContextMeter > writes the counts in en-US in the server's HTML)
 *
 * @example
 * <Composer
 *   label="Ask your agent"
 *   onSend={send}
 *   actions={<ContextMeter used={usage.total} limit={model.contextWindow} breakdown={[{ label: "Messages", tokens: usage.messages }, { label: "Tools", tokens: usage.tools }]} />}
 * />
 * <ContextMeter used={Math.round(chars / 4)} limit={200000} estimated />
 */
export function ContextMeter(props: ContextMeterProps): JSX.Element | null {
  const {
    used,
    limit,
    label = "Context window",
    estimated = false,
    breakdown,
    className,
    ref,
    // Guard props (hint types), never passed on.
    value,
    max,
    contextWindow,
    estimate,
  } = props;
  const described = useId();
  // The reader's locale is unknown on the server and during hydration, so both write the counts in en-US.
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    // Stryker disable next-line ArrowFunction: undefined, like false, reads as not yet hydrated.
    () => false,
  );
  const locale = hydrated ? undefined : "en-US";

  useAppearanceClassNameCheck(
    "ContextMeter",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; ContextMeter colours itself by how full the window is`
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "ContextMeter",
    process.env.NODE_ENV !== "production"
      ? () => [
          value !== undefined && ["value is not a prop; the tokens in use are used", "<ContextMeter used={48000} limit={200000} />"],
          max !== undefined && ["max is not a prop; the window's size is limit", "<ContextMeter used={48000} limit={200000} />"],
          contextWindow !== undefined && ["contextWindow is not a prop; the window's size is limit", "<ContextMeter used={used} limit={contextWindow} />"],
          estimate !== undefined && ["estimate is not a prop", "<ContextMeter used={used} limit={limit} estimated />"],
          !(limit > 0) && [`limit is ${String(limit)}, so there is no window to measure and the meter shows nothing`, "{contextWindow ? <ContextMeter used={used} limit={contextWindow} /> : null}"],
          !(used >= 0) && [`used is ${String(used)}; it counts tokens, from 0`, "<ContextMeter used={Math.max(0, used)} limit={limit} />"],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  if (!(limit > 0) || !Number.isFinite(limit)) return null;
  const tokens = used >= 0 ? used : 0;
  const percent = percentOf(tokens, limit);
  // The level follows the percentage shown, so 95% never shows in the warning tone.
  const level = levelFor(percent / 100);
  const spoken = valueTextOf(tokens, limit, estimated, locale, true);
  const shown = valueTextOf(tokens, limit, estimated, locale, false);

  return (
    <span data-slot="context-meter" data-ouro="context-meter" data-level={level} className={cn(rootClass, className)}>
      <Meter.Root data-slot="context-meter-meter" value={Math.min(tokens, limit)} min={0} max={limit} aria-label={label} aria-valuetext={spoken} className="sr-only" />
      <Popover
        title={label}
        side="top"
        align="end"
        modal={false}
        trigger={
          <Button
            ref={ref}
            data-ouro-control="context-meter"
            data-ouro-part="trigger"
            variant="plain"
            tone="secondary"
            aria-label={label}
            aria-describedby={described}
            className={level === "calm" ? undefined : "px-2"}
          >
            {/* The ring and the percentage say the level, in its colour. Alone, the ring makes the button a square. */}
            <span data-slot="context-meter-glyph" className={cn("inline-flex items-center gap-1", levelText[level])}>
              <Ring percent={percent} stroke={levelStroke[level]} />
              {level !== "calm" && (
                <span aria-hidden="true" data-slot="context-meter-percent" className={percentClass}>
                  {percent}%
                </span>
              )}
            </span>
          </Button>
        }
      >
        <div data-slot="context-meter-details" className="grid min-w-56 gap-3">
          <p data-slot="context-meter-summary" className="m-0 text-sm font-medium tabular-nums">{shown}</p>
          <span data-slot="context-meter-bar" aria-hidden="true" className={barClass}>
            <span data-slot="context-meter-bar-indicator" className={cn(barFillClass, levelStroke[level])} style={{ width: `${percent}%` }} />
          </span>
          {breakdown && breakdown.length > 0 && (
            <dl data-slot="context-meter-breakdown" className={rowsClass}>
              {breakdown.map((part) => (
                <div key={part.label} data-slot="context-meter-row" className="contents">
                  <dt>{part.label}</dt>
                  <dd>{tokensText(part.tokens, locale, estimated ? "~" : "")}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </Popover>
      <span id={described} hidden>
        {spoken}
      </span>
    </span>
  );
}
