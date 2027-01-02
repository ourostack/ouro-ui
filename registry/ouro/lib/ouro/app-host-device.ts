import { firstDayOfWeek } from "@/registry/ouro/components/ouro/calendar/calendar-styles";
import type { DeviceState } from "@/registry/ouro/lib/ouro/app-host-core";
import { FOLD_INPUT_EVENT, isFoldHostInput, type OuroFoldHostInput } from "@/registry/ouro/lib/ouro/use-fold-posture";

/** What the host reads from the browser itself, and tells its brain again when it changes. */
type Readings = Pick<DeviceState, "timeZone" | "firstDayOfWeek" | "foldedShut">;
/** What the page around the host reads, and tells it. */
type PageDevice = Omit<DeviceState, keyof Readings>;
type TimeZone = DeviceState["timeZone"];

const DAY_MS = 86_400_000;
/** What core's protocol owes the brain around now, in leap years: https://github.com/ourostack/ouro-ui-core/blob/main/standard/hx/app-host.md */
const OWED_BACK_MS = 5 * 366 * DAY_MS;
const OWED_AHEAD_MS = 366 * DAY_MS;
/** What it is given beyond that, so a day that passes or a clock put right needs nothing new. */
const SPARE_MS = 366 * DAY_MS;
/** Short enough that a zone's clock changes once within it at most. Morocco changes before and after Ramadan, and that lasts a month. */
const STEP_MS = 7 * DAY_MS;

/**
 * A zone's offsets around `now`, by the browser's own rules: its offset at the start, and each change after that.
 *
 * @internal
 * @claim "by the browser's own rules" registry/ouro/lib/ouro/app-host-device.test.ts verify:testExists(registry/ouro/lib/ouro/app-host-device.test.ts::a browser's time zone > gives %s the offset the browser has at every hour, with no change left out)
 */
export function timeZoneAround(now: number, name: string): TimeZone {
  const clock = new Intl.DateTimeFormat("en-US-u-ca-gregory-nu-latn", {
    timeZone: name, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
  });
  const offsetAt = (at: number): number => {
    const shown = Object.fromEntries(clock.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
    return Date.UTC(shown["year"]!, shown["month"]! - 1, shown["day"], shown["hour"], shown["minute"], shown["second"]) / 1_000 - at / 1_000;
  };
  // Whole days, so every offset is asked for at a whole second.
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  const from = today - OWED_BACK_MS - SPARE_MS;
  const until = today + OWED_AHEAD_MS + SPARE_MS;
  const transitions: TimeZone["transitions"] = [];
  const offsetSeconds = offsetAt(from);
  let offset = offsetSeconds;
  // Stryker disable next-line EqualityOperator: a turn that starts at the end looks again at the last second it has looked at
  for (let start = from; start < until; start += STEP_MS) {
    const end = Math.min(start + STEP_MS, until - 1_000);
    const next = offsetAt(end);
    if (next === offset) continue;
    let before = start, at = end;
    while (at - before > 1_000) {
      const middle = before + Math.floor((at - before) / 2_000) * 1_000;
      if (offsetAt(middle) === offset) before = middle;
      else at = middle;
    }
    transitions.push({ at, offsetSeconds: next });
    offset = next;
  }
  return { name, from, until, offsetSeconds, transitions };
}

const covers = ({ from, until }: TimeZone, now: number): boolean => Number(from) <= now - OWED_BACK_MS && now + OWED_AHEAD_MS <= Number(until);

/** A browser that can't tell where it is keeps its clock in UTC. */
function zoneName(): string {
  const name = new Intl.DateTimeFormat().resolvedOptions().timeZone as string | undefined;
  return name === undefined || name === "Etc/Unknown" ? "UTC" : name;
}

/** A language as the browser lists it, or null for one `Intl` refuses, such as Chromium's `en-US@posix` on a Linux without a language set. */
function readLocale(language: string): Intl.Locale | null {
  try {
    return new Intl.Locale(language);
  } catch {
    return null;
  }
}

/** A page learns the region only from a language the browser asks for. Without one, it's the region `Intl` takes for the first. */
function firstDay(): Readings["firstDayOfWeek"] {
  const locales = [...navigator.languages, navigator.language].map(readLocale).filter((one) => one !== null);
  const locale = locales.find((one) => one.region !== undefined) ?? locales[0];
  return (firstDayOfWeek(locale?.toString() ?? new Intl.DateTimeFormat().resolvedOptions().locale) || 7) as Readings["firstDayOfWeek"];
}

/**
 * Reads what a brain needs to know of this device and only the host can tell it: the time zone, the day a week starts on, and
 * whether a foldable is shut. `changed` is called when something may have changed.
 *
 * @internal
 */
export class BrowserDevice {
  private zone: TimeZone | null = null;
  private fold: OuroFoldHostInput | null = null;
  private readonly over = new AbortController();

  constructor(changed: () => void) {
    const { signal } = this.over;
    window.addEventListener(FOLD_INPUT_EVENT, (event) => {
      const { detail } = event as CustomEvent<unknown>;
      if (!isFoldHostInput(detail)) return;
      this.fold = detail;
      changed();
    }, { signal });
    // A person changes the zone or the region outside the page, and then comes back to it.
    window.addEventListener("focus", changed, { signal });
    window.addEventListener("languagechange", changed, { signal });
    document.addEventListener("visibilitychange", changed, { signal });
  }

  read(): Readings {
    const now = Date.now();
    const name = zoneName();
    if (this.zone?.name !== name || !covers(this.zone, now)) this.zone = timeZoneAround(now, name);
    return { timeZone: this.zone, firstDayOfWeek: firstDay(), foldedShut: this.isShut() };
  }

  /** What the app around the page says of its hinge. A narrow window isn't a shut one, so without a report it's false. */
  private isShut(): boolean {
    const left = (window as Window & { ouroFoldInput?: unknown }).ouroFoldInput;
    return (isFoldHostInput(left) ? left : this.fold)?.hinge.kind === "closed";
  }

  close(): void {
    this.over.abort();
  }
}

/**
 * The rest of what the browser says about the device now, which the page gives the host.
 *
 * @internal
 */
export function deviceNow(reducedMotion: boolean): PageDevice {
  const rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize);
  return {
    language: navigator.language,
    network: navigator.onLine ? "online" : "offline",
    // A browser's own text size is 16 pixels. A page that hides its root text can say 0, which is no size.
    textSize: rootSize > 0 ? rootSize / 16 : 1,
    reducedMotion,
  };
}

/**
 * What differs between two looks at the device, one change for each.
 *
 * @claim "one change for each" registry/ouro/lib/ouro/app-host-device.test.ts verify:testExists(registry/ouro/lib/ouro/app-host-device.test.ts::what an app hears about the device > is one change for each thing that differs)
 * @internal
 */
export function deviceChanges(before: PageDevice, now: PageDevice): { change: string; value: unknown }[] {
  return (Object.keys(now) as (keyof PageDevice)[])
    .filter((change) => now[change] !== before[change])
    .map((change) => ({ change, value: now[change] }));
}
