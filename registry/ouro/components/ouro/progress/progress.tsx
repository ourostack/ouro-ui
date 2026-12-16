"use client";

import { Progress as BaseProgress } from "@base-ui/react/progress";
import { useId, useSyncExternalStore, type CSSProperties, type JSX, type Ref } from "react";
import { toneFor } from "@/registry/ouro/lib/ouro/appearance-hints";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { toneWarning } from "@/registry/ouro/lib/ouro/tones";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

/** Props for {@link Progress}. */
export interface ProgressProps {
  /**
   * How far along the work is, from `min` to `max`. `null` while you don't know: the bar
   * is indeterminate and slides instead of filling.
   */
  value: number | null;
  /** What is in progress: "Uploading photos". It names the bar for screen readers. */
  label: string;
  /** Hides the label visually; screen readers still use it. */
  hideLabel?: boolean | undefined;
  /** Shows the value beside the label, as a percentage unless `format` says otherwise. */
  showValue?: boolean | undefined;
  /** The value at the start of the bar. @default 0 */
  min?: number | undefined;
  /** The value at the end of the bar, when the work is done. @default 100 */
  max?: number | undefined;
  /**
   * What screen readers say for the value while it is `null`, that the work is under way.
   * Translate it with the rest of your interface.
   * @default "Loading"
   */
  indeterminateText?: string | undefined;
  /**
   * How the value is written, for `showValue` and screen readers: `{ style: "unit", unit: "megabyte" }`.
   * In the reader's locale once the page has hydrated; en-US in the server's HTML and during
   * hydration, since the server cannot know the reader's.
   */
  format?: Intl.NumberFormatOptions | undefined;
  /**
   * Color role from the theme for the filled part, named after its token. `secondary` is
   * the muted foreground.
   * @default "primary"
   */
  tone?:
    | "primary"
    | "secondary"
    | "destructive"
    | "success"
    | "warning"
    | (string & { 'danger is "destructive"; accent is "primary"; neutral is "secondary"': never })
    | undefined;
  /**
   * How tall the bar is: `"thin"` is a hairline, for under a list header or the edge of a
   * panel; the default is the usual bar. The label and value stay as they are, and a thin
   * bar is still a `progressbar` with its name.
   * @default "default"
   */
  size?:
    | "default"
    | "thin"
    | (string & { 'xs, sm and small are "thin"; md, lg and large are "default"': never })
    | undefined;
  /** Layout only: margins, width, grid placement (`mt-4`, `max-w-sm`). Appearance classes warn in development; use `tone`. */
  className?: string | undefined;
  /** The progress bar's id, for `aria-describedby` or `aria-controls` elsewhere on the page. */
  id?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. An unknown value is `null`: `<Progress value={null}>`. */
  indeterminate?: { 'Use <Progress value={null}>': never };
  /** Not a prop. An unknown value is `null`: `<Progress value={null}>`. */
  isIndeterminate?: { 'Use <Progress value={null}>': never };
  /** Not a prop. A number `value` is determinate, `null` indeterminate. */
  variant?: { 'Use <Progress value={40}>, or value={null} while unknown': never };
  /** Not a prop. Ouro UI uses `tone`: `<Progress tone="success">`. */
  color?: { 'Use <Progress tone="success">': never };
}

// Class strings are literal so the app's Tailwind finds them when it compiles.
const tones = {
  primary: "bg-primary",
  secondary: "bg-muted-foreground",
  destructive: "bg-destructive",
  success: "bg-success",
  warning: "bg-warning",
} as const;

// Determinate, the bar is always full width and slides with `translate` (the compositor), not by
// animating the width Base UI sets inline, which `w-full!` overrides. Indeterminate, a third of
// the track slides across; with reduced motion the whole track pulses instead.
const indicatorClass =
  "absolute inset-y-0 start-0 h-full w-full! rounded-full " +
  "-translate-x-[calc(100%-var(--ouro-progress))] rtl:translate-x-[calc(100%-var(--ouro-progress))] " +
  "transition-[translate] duration-(--ouro-duration-slow) ease-(--ouro-ease-out) motion-reduce:transition-none " +
  "data-indeterminate:w-1/3! data-indeterminate:translate-x-0 rtl:data-indeterminate:translate-x-0 data-indeterminate:transition-none data-indeterminate:animate-[ouro-progress_1.4s_ease-in-out_infinite] " +
  "motion-reduce:data-indeterminate:w-full! motion-reduce:data-indeterminate:animate-[ouro-pulse_1.6s_ease-in-out_infinite]";

/** An empty subscription: here `useSyncExternalStore` only tells the server and hydration apart from the browser. */
// Stryker disable next-line ArrowFunction: React takes an unsubscribe of undefined as none, and this store never changes.
const noSubscription = () => () => {};

/**
 * A bar that shows how far along a task is, or that it is under way when you can't tell.
 * It is a labeled `progressbar`, so screen readers hear the label and the value.
 *
 * Use `Spinner` instead for a short wait with no measurable progress, and `Skeleton` to
 * hold the place of content that is loading.
 *
 * @group Feedback
 * @see https://ui.ouroboros.bot/docs/progress
 *
 * @example
 * <Progress label="Uploading photos" value={40} showValue />
 * <Progress label="Importing recipes" value={null} />
 */
export function Progress(props: ProgressProps): JSX.Element {
  const {
    value,
    label,
    hideLabel,
    showValue,
    min,
    max,
    format,
    indeterminateText = "Loading",
    tone: toneProp = "primary",
    size: sizeProp = "default",
    className,
    id,
    ref,
    // Guard props (hint types), dropped here so they never reach the DOM.
    indeterminate,
    isIndeterminate,
    variant,
    color,
  } = props;
  const low = min ?? 0;
  const span = (max ?? 100) - low;
  // An empty or backwards range (max equal to min, say while a total is still 0) shows an empty bar.
  const fraction = value === null || !(span > 0) ? 0 : Math.min(Math.max((value - low) / span, 0), 1);
  const tone = Object.hasOwn(tones, toneProp) ? (toneProp as keyof typeof tones) : "primary";
  const thin = sizeProp === "thin";
  // Base UI links the label in an effect, after the first render; an id of our own puts
  // aria-labelledby in the server HTML too.
  const labelId = `${useId()}-label`;
  useAppearanceClassNameCheck(
    "Progress",
    className,
    process.env.NODE_ENV !== "production" ? (token: string) => `tone="${toneFor(token)}"` : /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "Progress",
    process.env.NODE_ENV !== "production"
      ? () => [
          tone !== toneProp && toneWarning("Progress", String(toneProp), Object.keys(tones)),
          sizeProp !== "default" &&
            sizeProp !== "thin" && [
              `size="${String(sizeProp)}" is not a size`,
              '<Progress size="thin"> for 2px, or leave size off for 8px',
            ],
          indeterminate !== undefined && ["indeterminate is not a prop", "<Progress value={null}>"],
          isIndeterminate !== undefined && ["isIndeterminate is not a prop", "<Progress value={null}>"],
          variant !== undefined && [
            "variant is not a prop; a number value is determinate",
            "<Progress value={40}>, or value={null} while unknown",
          ],
          color !== undefined && ["color is not a prop", `<Progress tone="${toneFor(`bg-${String(color)}`)}">`],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );
  // The reader's locale is unknown on the server and during hydration, so both write the value in
  // en-US (Base UI keeps a formatter per locale, so no formatter made earlier in another locale is
  // reused), and the reader's browser switches to its own once hydrated.
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    // Stryker disable next-line ArrowFunction: undefined, like false, reads as not yet hydrated.
    () => false,
  );
  return (
    <BaseProgress.Root
      data-slot="progress"
      ref={ref}
      locale={hydrated ? undefined : "en-US"}
      id={id}
      value={value}
      {...(min !== undefined && { min })}
      {...(max !== undefined && { max })}
      {...(format !== undefined && { format })}
      aria-labelledby={labelId}
      getAriaValueText={(formatted, current) => (current === null ? indeterminateText : formatted)}
      data-ouro="progress"
      className={cn("grid w-full gap-1.5", className)}
    >
      <div data-slot="progress-header" className={hideLabel ? "sr-only" : "flex items-baseline justify-between gap-3 text-sm"}>
        <BaseProgress.Label data-slot="progress-label" id={labelId} data-ouro-progress-label="" className="font-medium text-foreground">
          {label}
        </BaseProgress.Label>
        {showValue && value !== null && (
          <BaseProgress.Value data-slot="progress-value" data-ouro-progress-value="" className="text-muted-foreground tabular-nums" />
        )}
      </div>
      <BaseProgress.Track data-slot="progress-track" data-ouro-progress-track="" className={cn("relative block w-full overflow-hidden rounded-full bg-secondary", thin ? "h-ouro-0_5" : "h-ouro-2")}>
        <BaseProgress.Indicator
          data-slot="progress-indicator"
          data-ouro-progress-indicator=""
          className={cn(indicatorClass, tones[tone])}
          style={{ "--ouro-progress": `${fraction * 100}%` } as CSSProperties}
        />
      </BaseProgress.Track>
    </BaseProgress.Root>
  );
}
