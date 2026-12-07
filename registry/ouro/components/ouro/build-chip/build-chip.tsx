"use client";

import { useSyncExternalStore, type JSX, type MouseEvent, type Ref } from "react";
import { announce } from "@/registry/ouro/lib/ouro/announce";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Menu, MenuGroup, MenuItem, MenuRadioGroup, MenuRadioItem } from "@/registry/ouro/components/ouro/menu/menu";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

/** One build in a {@link BuildChip}'s picker. */
export interface BuildChipBuild {
  /** Reported to `onSelect`, and matched against `current`. */
  id: string;
  /** What shows in the trigger and the picker: "Official 1.2.3", or a branch name such as "feature/x". A name a person can use, not an id. */
  label: string;
  /** When the build was made, as a `Date.now()` value. The picker reads it as "built 12 min ago", after the page has hydrated. */
  builtAt?: number | undefined;
  /** Developer detail for this build, such as its commit. Kept out of sight: a person copies it with the picker's "Copy build info" item. */
  info?: string | undefined;
  /** Local edits since the build's own commit, not yet in any build. Adds "+ edits" after the label. @default false */
  dirty?: boolean | undefined;
}

/** How far the running build trails the official one, for {@link BuildChip}'s `skew` prop. */
export interface BuildChipSkew {
  /** What's out of step: "2 commits behind main". Shown above the fix, in the chip's neutral tone. */
  message: string;
  /** The fix's label: "Update". */
  fixLabel: string;
  /** Runs the fix a person chooses. The chip does not close itself; `onFix` does, by changing `current`. */
  onFix: (event: MouseEvent<HTMLElement>) => void;
}

/** The words {@link BuildChip} says, for apps in other languages. */
export interface BuildChipLabels {
  /** Names the picker for screen readers; a sighted person reads it as the trigger's own text. @default "Build" */
  group?: string | undefined;
  /** Appended to a dirty build's label. @default "+ edits" */
  dirty?: string | undefined;
  /** The picker's item that copies the current build's `info`. @default "Copy build info" */
  copyInfo?: string | undefined;
  /** What screen readers hear once `info` is on the clipboard. @default "Copied" */
  copied?: string | undefined;
  /** Says how long ago a build was made; `when` is already worded, like "12 min. ago". @default `built ${when}` */
  built?: ((when: string) => string) | undefined;
}

/** Props for {@link BuildChip}. */
export interface BuildChipProps {
  /** The picker's builds, official first: the official one and the builds serving now. */
  builds: readonly BuildChipBuild[];
  /** The id, from `builds`, of the build this window is running. */
  current: string;
  /** How far behind the official build `current` is, with its fix. Omit it when `current` is the official build. */
  skew?: BuildChipSkew | undefined;
  /** Called with a build's id when a person chooses it from the picker. */
  onSelect?: ((id: string) => void) | undefined;
  /** The words, for another language. */
  labels?: BuildChipLabels | undefined;
  /** Layout only: margins, placement (`ms-auto`). Appearance classes warn in development. */
  className?: string | undefined;
  /** Reaches the root. */
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. Ouro UI says `builds`: `<BuildChip builds={[...]} current="id">`. */
  options?: { 'Use <BuildChip builds={[...]} current="id">': never };
}

const words = { group: "Build", dirty: "+ edits", copyInfo: "Copy build info", copied: "Copied" };

/** "12 min. ago" for a time in the past, in the page's language. */
function relative(builtAt: number, now: number): string {
  const minutes = Math.round((builtAt - now) / 60000);
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "short" });
  if (Math.abs(minutes) < 60) return format.format(minutes, "minute");
  if (Math.abs(minutes) < 1440) return format.format(Math.round(minutes / 60), "hour");
  return format.format(Math.round(minutes / 1440), "day");
}

/** A build's label, with "+ edits" after it when it is dirty. */
function buildLabel(build: BuildChipBuild, dirtyWord: string): string {
  return build.dirty ? `${build.label} ${dirtyWord}` : build.label;
}

let clockNow = 0;
function startClock(): () => void {
  clockNow = Date.now();
  return () => {};
}
const readClock = () => clockNow;
const serverClock = () => 0;

/**
 * A compact, neutral chip for the title bar, like Xcode's scheme and activity area: it names the
 * build the window runs ("Official 1.2.3", or a branch name with "+ edits" for local changes not
 * yet in any build), and opens a picker of the official build plus the builds serving now so a
 * person can switch to the official build from the trigger. A `skew` line reads how far behind the
 * current build is and offers its fix, in the same neutral tone as the rest of the chip, since
 * running another build is routine, not an error.
 *
 * Use `Badge` instead for a status label with no picker, and `Menu` directly for an actions list
 * that isn't a choice of running builds.
 *
 * @group Feedback
 * @see https://ui.ouroboros.bot/docs/build-chip
 *
 * @example
 * <BuildChip
 *   builds={[{ id: "official", label: "Official 1.2.3" }, { id: "w1", label: "feature/x", builtAt: Date.now() - 12 * 60_000, info: buildInfo, dirty: true }]}
 *   current="w1"
 *   skew={{ message: "2 commits behind main", fixLabel: "Update", onFix: rebase }}
 *   onSelect={switchTo}
 * />
 */
export function BuildChip(props: BuildChipProps): JSX.Element {
  const {
    builds,
    current,
    skew,
    onSelect,
    labels,
    className,
    ref,
    // Guard props (hint types), dropped here so they never reach the DOM.
    options,
  } = props;
  void options;
  const group = labels?.group ?? words.group;
  const dirtyWord = labels?.dirty ?? words.dirty;
  const active = builds.find((build) => build.id === current);
  // The clock is read after hydration, so the server's and the browser's first render agree.
  const clock = useSyncExternalStore(startClock, readClock, serverClock);
  const now = clock === 0 ? undefined : clock;
  const builtWords = labels?.built ?? ((when: string) => `built ${when}`);
  const pickerLabel = (build: BuildChipBuild) => {
    const label = buildLabel(build, dirtyWord);
    return build.builtAt !== undefined && now !== undefined ? `${label} · ${builtWords(relative(build.builtAt, now))}` : label;
  };
  const copyInfo = () => {
    const info = active?.info;
    if (info === undefined) return;
    void navigator.clipboard?.writeText(info).then(() => announce(labels?.copied ?? words.copied), () => {});
  };
  useAppearanceClassNameCheck(
    "BuildChip",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; BuildChip takes its colors from the theme`
      : // Stryker disable next-line StringLiteral: the production branch never runs under test
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "BuildChip",
    process.env.NODE_ENV !== "production"
      ? () => [
          builds.length === 0 && ["builds is empty, so there is nothing to choose", '<BuildChip builds={[{ id: "official", label: "Official 1.2.3" }]} current="official" />'],
          builds.length > 0 && active === undefined && [`current="${current}" is not in builds, so the trigger shows no build`, "<BuildChip builds={builds} current={builds[0].id} />"],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );
  return (
    <div ref={ref} data-ouro="build-chip" data-slot="build-chip" className={cn("inline-flex", className)}>
      <Menu
        trigger={
          <Button variant="soft" tone="secondary" size="sm" data-ouro-control="build-chip" data-ouro-part="trigger">
            {active ? buildLabel(active, dirtyWord) : current}
          </Button>
        }
      >
        <MenuRadioGroup label={group} value={current} onValueChange={onSelect}>
          {builds.map((build) => (
            <MenuRadioItem key={build.id} value={build.id}>
              {pickerLabel(build)}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        {active?.info !== undefined && (
          <MenuItem onClick={copyInfo}>{labels?.copyInfo ?? words.copyInfo}</MenuItem>
        )}
        {skew && (
          <MenuGroup label={skew.message}>
            <MenuItem onClick={skew.onFix}>{skew.fixLabel}</MenuItem>
          </MenuGroup>
        )}
      </Menu>
    </div>
  );
}
