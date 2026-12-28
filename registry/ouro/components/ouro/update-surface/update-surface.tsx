"use client";

import { useEffect, useRef, useState, type JSX, type Ref, type RefObject } from "react";
import { Badge } from "@/registry/ouro/components/ouro/badge/badge";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Progress } from "@/registry/ouro/components/ouro/progress/progress";
import { updateStates, stateInfo, root, type UpdateState } from "@/registry/ouro/components/ouro/update-surface/update-surface-styles";
import { announce } from "@/registry/ouro/lib/ouro/announce";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { devWarn } from "@/registry/ouro/lib/ouro/dev";
import { updatePlacementMessages, updatePlacementProblem } from "@/registry/ouro/lib/ouro/update-placement";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { StatusRow } from "@/registry/ouro/lib/ouro/status-row";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

const quiet = "text-[color-mix(in_oklab,var(--muted-foreground)_80%,var(--foreground))]";
const warn = "text-[color-mix(in_oklab,var(--warning)_75%,var(--foreground))]";

const placementFix = "give the update its own compact window (a desktop shell), a compact popover from UpdateChit (web) or an About or settings row; after restart call announceUpdated({ appName, version })";

function useNonModalUpdate(component: string, element: RefObject<HTMLElement | null>, ownWindow = false): void {
  const key = useRef({});
  useEffect(() => {
    /* istanbul ignore else @preserve -- production only */
    if (process.env.NODE_ENV !== "production") {
      const node = element.current;
      // UpdateChit renders nothing outside its two states.
      if (!node) return;
      // The first pass reads no layout; the ResizeObserver's first callback comes after paint and checks the height.
      const check = (skipHeight = false) => {
        const problem = updatePlacementProblem(node, ownWindow || skipHeight);
        if (problem) devWarn(component, updatePlacementMessages[problem], placementFix, key.current);
      };
      // Stryker disable next-line BooleanLiteral: reading the height on the first pass only warns sooner; the once-per-instance message is the same, and the mount-reads test holds the no-layout rule.
      check(true);
      const observer = new MutationObserver(() => check());
      for (let ancestor = node.parentElement; ancestor; ancestor = ancestor.parentElement) {
        observer.observe(ancestor, { attributes: true, attributeFilter: ["aria-modal", "open"] });
      }
      const resize = new ResizeObserver(() => check());
      // Stryker disable next-line ConditionalExpression: a rendered update always has a parent; the guard only satisfies the type.
      /* istanbul ignore else @preserve -- a rendered update always has a parent */
      if (node.parentElement) resize.observe(node.parentElement);
      return () => {
        observer.disconnect();
        resize.disconnect();
      };
    }
  });
}

/** Props for {@link UpdateSurface}. */
export interface UpdateSurfaceProps {
  /**
   * Where the update is, by the names of Ouro's release-update model (Swift's `ReleaseUpdateStateKind`):
   * `notChecked`, `checking`, `current`, `updateAvailable`, `installing`, `readyToRelaunch`, `installed`,
   * `unavailable` and `failed`. An unknown name renders `notChecked`.
   */
  state: UpdateState | (string & { 'Use "notChecked", "checking", "current", "updateAvailable", "installing", "readyToRelaunch", "installed", "unavailable" or "failed"': never });
  /** The app's name, for the sentences: "Tandem is up to date". */
  appName: string;
  /** The version running now. */
  current?: string | undefined;
  /** The version on offer: the one available, downloading, ready or just installed. */
  version?: string | undefined;
  /** The release channel, shown with the versions. */
  channel?: string | undefined;
  /**
   * How far `installing` has got, as a fraction. Leave it out while unknown: the bar is
   * indeterminate. `checking` shows an indeterminate bar.
   */
  progress?: number | undefined;
  /** Plain words about the state, under the status line ("Downloading from the update server"). */
  message?: string | undefined;
  /** More detail under the status line; `message` wins when both are passed. */
  detail?: string | undefined;
  /** A problem to draw attention to, in the warning colour; it wins over `message` and `detail`. */
  warning?: string | undefined;
  /** When the last check happened, already written for the reader ("Checked 9:41 AM"). */
  checkedAt?: string | undefined;
  /** What is new in the version on offer. */
  whatsNew?: { version?: string | undefined; text: string } | undefined;
  /** An earlier version the person can go back to; with `onGoBack` it adds the button. */
  back?: { version: string } | undefined;
  /**
   * `inline` is an About or settings row; `prominent` is a non-modal banner of one line (the state, its detail and
   * the one action to take), leaving the facts, What's New, Go Back and release notes to the others; `window` fills a compact
   * utility window whose height fits the content, for a shell that opens updates in a window of its own.
   * `installed` renders inline even when prominent is requested; use `announceUpdated` after restart.
   * @default "inline"
   */
  presentation?: "inline" | "prominent" | "window" | (string & { 'Use "inline", "prominent" or "window"': never }) | undefined;
  /** Runs Check for updates; it is also the retry after `failed`. */
  onCheck?: (() => void) | undefined;
  /** Runs Download update, shown while `updateAvailable`. */
  onDownload?: (() => void) | undefined;
  /** Runs Relaunch to update, shown while `readyToRelaunch`. Leave it out where the app cannot restart. */
  onRelaunch?: (() => void) | undefined;
  /** Runs Go back, shown when `back` is given. */
  onGoBack?: (() => void) | undefined;
  /** Opens the release notes; adds View release notes. */
  onOpenRelease?: (() => void) | undefined;
  /**
   * @deprecated Installed updates need no acknowledgement. Use `announceUpdated({ appName, version })` after restart.
   * @claim "updates need no acknowledgement" registry/ouro/components/ouro/update-surface/update-surface.test.tsx verify:testExists(registry/ouro/components/ouro/update-surface/update-surface.test.tsx::UpdateSurface > corrects a prominent installed surface to inline and names announceUpdated once)
   */
  onDismiss?: (() => void) | undefined;
  /** Replaces the words on the buttons, for translation: `{ check: "Nach Updates suchen" }`. */
  labels?: Partial<Record<"check" | "retry" | "download" | "relaunch" | "goBack" | "releaseNotes" | "dismiss", string>> | undefined;
  /** Layout only: margins, width, grid placement. Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLElement> | undefined;

  /** Not a prop. The names go in `state`: `<UpdateSurface state="current">`. */
  status?: { 'Use <UpdateSurface state="current">': never };
  /** Not a prop. Downloading is `installing`: `<UpdateSurface state="installing" progress={0.4}>`. */
  downloading?: { 'Use <UpdateSurface state="installing" progress={0.4}>': never };
  /** Not a prop. Installing is `onDownload`, relaunching `onRelaunch`: `<UpdateSurface onDownload={download}>`. */
  onInstall?: { 'Use onDownload={download} or onRelaunch={relaunch}': never };
  /** Not a prop. Retrying is `onCheck`: `<UpdateSurface state="failed" onCheck={check}>`. */
  onRetry?: { 'Use onCheck={check}': never };
  /** Not a prop. The failure's words are `message` or `warning`: `<UpdateSurface state="failed" warning="No network">`. */
  error?: { 'Use <UpdateSurface state="failed" warning="No network">': never };
}

/**
 * The sentence for a state, in sentence case with a typographic ellipsis while work is in progress. `failed` covers a
 * check, a download and an install, so `before`, the state it came from, says which; unknown, the line names both.
 */
function statusLine(state: UpdateState, before: UpdateState | null, appName: string, version: string | undefined): string {
  switch (state) {
    case "notChecked":
      return "Updates have not been checked yet.";
    case "checking":
      return "Checking for updates…";
    case "current":
      return `${appName} is up to date.`;
    case "updateAvailable":
      return version ? `Update ${version} is available.` : "An update is available.";
    case "installing":
      return "Installing update…";
    case "readyToRelaunch":
      return version ? `Update ${version} is downloaded and ready to install.` : "The update is downloaded and ready to install.";
    case "installed":
      return version ? `Updated to ${version} on this launch.` : "Updated on this launch.";
    case "unavailable":
      return "Updates are unavailable.";
    case "failed":
      if (before === "checking") return "Couldn't check for updates.";
      if (before === "installing" || before === "readyToRelaunch") return version ? `Update ${version} failed.` : "The update failed.";
      return "The update check or install failed.";
  }
}

/**
 * Shows where an app's update is, and what the person can do about it. A badge names the state, one line
 * says it, and the buttons that fit it sit beneath: Check for updates, Download update, Relaunch to update,
 * and Try again after a failure. It is calm when the app is current and asks to be seen when an update is
 * available or ready. Screen readers hear a change of state politely; `announceUpdated` owns the
 * installed confirmation so it is not announced twice.
 *
 * The states and their meanings follow Ouro's native release-update model
 * (`ReleaseUpdateViewState` in ouro-native-apple-app-shell), name for name:
 *
 * | State | Label | Tone | Bar | Meaning |
 * |---|---|---|---|---|
 * | `notChecked` | Not checked | neutral | no | Nothing has been checked yet. |
 * | `checking` | Checking | neutral | indeterminate | Looking for a newer version. |
 * | `current` | Current | success | no | Running the latest version. |
 * | `updateAvailable` | Available | warning | no | A newer version exists; `version` names it. |
 * | `installing` | Installing | neutral | `progress` or indeterminate | Downloading or installing it. |
 * | `readyToRelaunch` | Ready | warning | no | Downloaded; a relaunch finishes it. |
 * | `installed` | Installed | success | no | Updated on this launch; an inline About or settings row. |
 * | `unavailable` | Unavailable | neutral | no | This build can't update itself. |
 * | `failed` | Failed | destructive | no | The check or the update didn't finish, and the line says which when `checking`, `installing` or `readyToRelaunch` came just before (first rendered as `failed`, it names both); `warning` or `message` says why, and Try again checks again. |
 *
 * An update opens in a compact window of its own (a desktop shell; `presentation="window"` fills it),
 * a compact popover from `UpdateChit` (web) or an About or settings row. Keep it out of a Sheet, a bar and a modal, and don't blur or cover the app or ask
 * for acknowledgement. Use `UpdateChit` for an update that's ready. After restart, call
 * `announceUpdated({ appName, version, onOpenRelease })` from `lib/ouro/toast`, with `Toaster` at the
 * app root, for a small toast; keep `installed` inline in About or settings.
 * Development messages name the fix for a modal, a Sheet, a container much taller than the update, or a prominent installed surface.
 *
 * Use `Porthole` instead for a quiet status spot that shows only when something needs attention, `Alert`
 * for a notice that isn't about updates, and `Progress` for a bar on its own.
 *
 * @group Feedback
 * @see https://ui.ouroboros.bot/docs/update-surface
 *
 * @example
 * <UpdateSurface state="updateAvailable" appName="Tandem" current="1.3" version="1.4" onDownload={download} onCheck={check} />
 * @claim "installed confirmation so it is not announced twice" registry/ouro/components/ouro/update-surface/update-surface.updated.test.tsx verify:testExists(registry/ouro/components/ouro/update-surface/update-surface.updated.test.tsx::announceUpdated > announces the installed update only through the toast beside a changing settings row)
 */
export function UpdateSurface(props: UpdateSurfaceProps): JSX.Element {
  const {
    state: stateProp,
    appName,
    current,
    version,
    channel,
    progress,
    message,
    detail,
    warning,
    checkedAt,
    whatsNew,
    back,
    // Stryker disable next-line StringLiteral: an empty presentation falls back to the same inline layout
    presentation: presentationProp = "inline",
    onCheck,
    onDownload,
    onRelaunch,
    onGoBack,
    onOpenRelease,
    labels,
    className,
    ref,
    // Guard props (hint types), dropped here so they never reach the DOM.
    status,
    downloading,
    onInstall,
    onRetry,
    error,
  } = props;
  const state: UpdateState = (updateStates as readonly string[]).includes(stateProp) ? (stateProp as UpdateState) : "notChecked";
  const presentation = presentationProp === "window" ? "window" : presentationProp === "prominent" && state !== "installed" ? "prominent" : "inline";
  const info = stateInfo[state];
  const [seen, setSeen] = useState<{ state: UpdateState; before: UpdateState | null }>({ state, before: null });
  if (seen.state !== state) setSeen({ state, before: seen.state });
  const line = statusLine(state, seen.before, appName, version);
  const text = warning ?? message ?? detail;
  const word = { check: "Check for updates", retry: "Try again", download: "Download update", relaunch: "Relaunch to update", goBack: "Go back", releaseNotes: "View release notes", ...labels };
  useAppearanceClassNameCheck(
    // Stryker disable next-line StringLiteral: the name only prefixes a development message
    "UpdateSurface",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; the surface's color follows its state, and its look is presentation`
      : // Stryker disable next-line StringLiteral: the production branch never runs under test
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "UpdateSurface",
    process.env.NODE_ENV !== "production"
      ? () => [
          state === "installed" && presentationProp === "prominent" && ["installed updates belong inline, not in a confirmation card", "announceUpdated({ appName, version, onOpenRelease }); keep <UpdateSurface state=\"installed\" presentation=\"inline\" /> in About or settings"],
          state !== stateProp && [`state="${String(stateProp)}" is not a state; use ${updateStates.map((name) => `"${name}"`).join(", ")}`, '<UpdateSurface state="notChecked" appName="Tandem">'],
          status !== undefined && ["status is not a prop; the state is `state`", '<UpdateSurface state="current" appName="Tandem">'],
          downloading !== undefined && ["downloading is not a prop; a download is `installing`", '<UpdateSurface state="installing" progress={0.4} appName="Tandem">'],
          onInstall !== undefined && ["onInstall is not a prop; use onDownload or onRelaunch", "<UpdateSurface onDownload={download} onRelaunch={relaunch}>"],
          onRetry !== undefined && ["onRetry is not a prop; a retry is onCheck", '<UpdateSurface state="failed" onCheck={check} appName="Tandem">'],
          error !== undefined && ["error is not a prop; say why with warning or message", '<UpdateSurface state="failed" warning="No network" appName="Tandem">'],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  // The change is news; the first render is not.
  const previous = useRef<string | null>(null);
  useEffect(() => {
    const first = previous.current === null;
    // Stryker disable next-line ConditionalExpression: a rerun with the same state returns early on the previous-state check, either way
    const changed = previous.current !== state;
    previous.current = state;
    if (first || !changed || state === "installed") return;
    return announce(line);
    // The words follow the state; a new translation alone is not news.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // A press that changes the state may remove the button that held focus: keep focus in the surface.
  const surface = useRef<HTMLElement | null>(null);
  useNonModalUpdate("UpdateSurface", surface, presentation === "window");
  const held = useRef(false);
  useEffect(() => {
    const element = surface.current;
    // Stryker disable next-line ConditionalExpression: a mounted surface always has its element; the guard satisfies the type
    /* istanbul ignore if @preserve -- a mounted surface always has its element */
    if (element === null) return;
    if (!held.current) return;
    const active = element.ownerDocument.activeElement;
    // Stryker disable next-line ConditionalExpression: a document's active element is its body when nothing holds focus, never null
    if (active !== null && active !== element.ownerDocument.body) return;
    // Stryker disable next-line BooleanLiteral,ObjectLiteral: whether the page scrolls is not observable in the browser test
    (element.querySelector<HTMLElement>("button:not([disabled])") ?? element).focus({ preventScroll: true });
  }, [state]);

  const band = presentation === "prominent";
  const checking = state === "checking";
  const installing = state === "installing";
  const buttons = [
    onCheck && (state === "notChecked" || state === "current" || state === "checking" || state === "installed" || state === "failed") && (
      <Button
        key="check"
        data-ouro-control="update-surface"
        data-ouro-part="check" data-ax-action="check"
        size="sm"
        variant={state === "failed" ? "solid" : "outline"}
        disabledReason={checking ? "Checking for updates…" : undefined}
        onClick={onCheck}
      >
        {state === "failed" ? word.retry : word.check}
      </Button>
    ),
    onDownload && state === "updateAvailable" && (
      <Button key="download" data-ouro-control="update-surface" data-ouro-part="download" data-ax-action="download" size="sm" onClick={onDownload}>
        {word.download}
      </Button>
    ),
    onRelaunch && state === "readyToRelaunch" && (
      <Button key="relaunch" data-ouro-control="update-surface" data-ouro-part="relaunch" data-ax-action="relaunch" size="sm" onClick={onRelaunch}>
        {word.relaunch}
      </Button>
    ),
    onGoBack && back && !installing && !band && (
      <Button key="back" data-ouro-control="update-surface" data-ouro-part="go-back" data-ax-action="go-back" size="sm" variant="outline" onClick={onGoBack}>
        {`${word.goBack} to ${back.version}`}
      </Button>
    ),
    onOpenRelease && !band && (
      <Button key="release" data-ouro-control="update-surface" data-ouro-part="release-notes" size="sm" variant="outline" onClick={onOpenRelease}>
        {word.releaseNotes}
      </Button>
    ),
  ].filter(Boolean);
  const facts = band ? [] : [
    current !== undefined && ["Current", current],
    version !== undefined && state !== "current" && state !== "notChecked" && ["Latest", version],
    channel !== undefined && ["Channel", channel],
  ].filter(Boolean) as [string, string][];

  return (
    <section
      ref={(node) => {
        surface.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref) (ref as { current: HTMLElement | null }).current = node;
      }}
      role="group"
      // Stryker disable next-line UnaryOperator: tabIndex 1 vs -1 is not observable to the focus tests, which focus the surface by script
      tabIndex={-1}
      onFocus={() => {
        held.current = true;
      }}
      onBlur={(event) => {
        // Stryker disable next-line ConditionalExpression: forcing true only changes focus hold for an already removed node, which jsdom-free tests cannot observe
        /* istanbul ignore else @preserve -- a removed node's blur is not delivered in every browser */
        if (event.target.isConnected) held.current = false;
      }}
      aria-label="Update status"
      data-ouro="update-surface"
      data-slot="update-surface"
      data-state={state}
      data-presentation={presentation}
      // Stryker disable next-line ConditionalExpression: the wash tint is a decorative class, asserted by the prominent story baseline
      className={cn(root[presentation], band && [info.wash, text && buttons.length > 0 && "sm:items-center"], className)}
    >
      {band ? (
        <StatusRow
          slot="update-surface"
          tone={info.tone}
          title={<span data-ouro-update-line="">{line}</span>}
          description={text ? <span data-slot="update-surface-detail" data-ouro-update-detail="" className={cn(warning !== undefined && warn)}>{text}</span> : undefined}
          action={buttons.length > 0 ? buttons : undefined}
        />
      ) : (
        <>
          <div data-slot="update-surface-header" className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Badge tone={info.tone} variant="soft" dot>
              {info.label}
            </Badge>
            <p data-slot="update-surface-line" data-ouro-update-line="" className="m-0 min-w-0 flex-1 font-medium">
              {line}
            </p>
          </div>
          {text && (
            <p data-slot="update-surface-detail" data-ouro-update-detail="" className={cn("m-0", warning !== undefined ? warn : quiet)}>
              {text}
            </p>
          )}
        </>
      )}
      {info.progress && (
        <Progress
          className="basis-full"
          label={checking ? "Checking for updates" : "Installing update"}
          hideLabel
          value={installing && progress !== undefined ? Math.min(Math.max(progress, 0), 1) * 100 : null}
          indeterminateText={checking ? "Checking for updates" : "Installing update"}
        />
      )}
      {facts.length > 0 && (
        <dl data-slot="update-surface-facts" className={cn("m-0 flex flex-wrap gap-x-5 gap-y-1 text-xs", quiet)}>
          {facts.map(([name, value]) => (
            <div key={name} data-slot="update-surface-fact" className="flex gap-1.5">
              <dt data-slot="update-surface-fact-name">{name}</dt>
              <dd data-slot="update-surface-fact-value" className="m-0 font-medium text-foreground tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {checkedAt && !band && <p data-slot="update-surface-checked" className={cn("m-0 text-xs", quiet)}>{checkedAt}</p>}
      {whatsNew && !band && (state === "updateAvailable" || state === "readyToRelaunch" || state === "installed") && (
        <div data-slot="update-surface-whats-new" data-ouro-whats-new="" className="grid gap-1 border-t border-border pt-3">
          <p data-slot="update-surface-whats-new-title" className="m-0 font-medium">{whatsNew.version ? `What's new in ${whatsNew.version}` : "What's new"}</p>
          <p data-slot="update-surface-whats-new-text" className={cn("m-0 whitespace-pre-line", quiet)}>{whatsNew.text}</p>
        </div>
      )}
      {buttons.length > 0 && !band && <div data-slot="update-surface-actions" className="flex flex-wrap items-center gap-2">{buttons}</div>}
    </section>
  );
}

/** Props for {@link UpdateChit}. */
export interface UpdateChitProps {
  /** The update's state, by the names `UpdateSurface` takes. The chit shows for `readyToRelaunch` and `updateAvailable`, and is empty otherwise. */
  state: UpdateSurfaceProps["state"];
  /** The version on offer, written into the chit: "Update 1.4 ready". */
  version?: string | undefined;
  /** Opens the `UpdateSurface` in its own compact window, a compact popover anchored to the chit, or an About or settings row, not a Sheet or a bar. Restarting is the person's, in the surface. */
  onOpen: () => void;
  /** Whether the surface it opens is showing, for a chit that opens a popover. */
  expanded?: boolean | undefined;
  /** Replaces the chit's words, for translation. */
  labels?: Partial<Record<"ready" | "available", string>> | undefined;
  /** Layout only: margins, grid placement. Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLButtonElement & HTMLSpanElement> | undefined;
}

/**
 * A compact pill for a header or toolbar that says an update is ready, and opens the `UpdateSurface` where
 * the person acts. It shows for `readyToRelaunch` and `updateAvailable`, and is empty in other states.
 * It is a button that opts out of a window's drag region, and pressing it opens the surface, where the person restarts.
 * Keep it in the app window, outside modals and Sheets: never blur or cover the window or ask for acknowledgement.
 * After restart use `announceUpdated` from `lib/ouro/toast`, not a confirmation card.
 *
 * Use `UpdateSurface` instead for the update's whole state, and `Porthole` for a quiet footer spot.
 *
 * @group Feedback
 * @see https://ui.ouroboros.bot/docs/update-surface
 *
 * @example
 * <UpdateChit state="readyToRelaunch" version="1.4" onOpen={() => setOpen(true)} />
 */
export function UpdateChit(props: UpdateChitProps): JSX.Element | null {
  const { state, version, onOpen, expanded, labels, className, ref } = props;
  const element = useRef<HTMLButtonElement & HTMLSpanElement>(null);
  const mergedRef = useMergedRef(ref, element);
  useNonModalUpdate("UpdateChit", element);
  if (state !== "readyToRelaunch" && state !== "updateAvailable") return null;
  const ready = state === "readyToRelaunch";
  const text = ready ? (labels?.ready ?? (version ? `Update ${version} ready` : "Update ready")) : (labels?.available ?? (version ? `Update ${version} available` : "Update available"));
  return (
    <Badge
      ref={mergedRef}
      tone="warning"
      variant="soft"
      dot
      onClick={onOpen}
      aria-expanded={expanded}
      aria-haspopup={expanded === undefined ? undefined : "dialog"}
      className={cn("[app-region:no-drag] [-webkit-app-region:no-drag]", className)}
      data-ouro-update-chit=""
      data-state={state}
      data-ax-action="open-update"
      data-ouro-control="update-surface"
      data-ouro-part="chit"
    >
      {text}
    </Badge>
  );
}
