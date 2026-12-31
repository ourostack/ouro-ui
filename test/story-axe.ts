import type { ComponentType } from "react";
import { vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { audit, axeExclude, describeFindings, type GateFinding } from "@/registry/ouro/lib/ouro/testing/axe";
import { openPopupSelector, otherPopups } from "@/registry/ouro/lib/ouro/testing/popups";
import { accessibleName, closeOverlay, isVisible, openListed, overlayOpeners, renderStoryPage, settle, storyRun } from "./stories.tsx";

// The axe scan every story gets: test/stories.test.tsx under the Ouro theme at two widths, and
// test/themes/ under each shadcn theme fixture. It is the gate (`audit` in the test kit, registry/ouro/lib/ouro/testing/axe.ts): every rule,
// every violation whatever its impact, and every check axe could not decide unless a
// measurement passes it, with the story placed in a page's main landmark under its heading.

export { describeFindings };

/**
 * Scans the page, or only `within` when given. A list's popup (Combobox, Select) is scanned on
 * its own: while it is open, Base UI hides the rest of the page from assistive tech with
 * `aria-hidden` (FloatingFocusManager), so axe would report the page's focusable fields as
 * hidden yet focusable (aria-hidden-focus). Focus stays in the input, and Tab closes the
 * popup and unhides the page; the closed scan covers the page itself. With `keepPasses`, a text
 * the scan measured keeps its pass for the next scan that keeps passes too, while nothing painted
 * around it changes (audit's own option).
 */
export async function scan(within?: HTMLElement, { keepPasses = false }: { keepPasses?: boolean } = {}): Promise<GateFinding[]> {
  // Base UI's focus-trap guards are excluded, not a rule (axeExclude, which ships to
  // apps). On Apple platforms' WebKit they take `role="button"` on purpose, with no name,
  // so VoiceOver's virtual cursor fires focus on them and the modal's trap catches it
  // (Base UI utils/FocusGuard). Elsewhere they are aria-hidden. They are visually hidden
  // and never reached by Tab.
  return audit({ include: [within ?? document.documentElement], exclude: axeExclude.map((selector) => [selector]) }, { keepPasses });
}

/**
 * How long one story's scan may take: a story with many overlays opens and scans each in turn
 * (Reorderable/ScrollsInPlace opens ten, about 10s on its own), and the suites run beside each other.
 */
export const storyScanTimeout = 30_000;

/** One node the gate flagged in a story: the phase it was scanned in, the rule and the node's selector. */
export interface StoryViolation {
  /** `closed`, or `with "<opener>" open`. */
  phase: string;
  rule: string;
  target: string;
}

/**
 * Renders a story as a page shows it and scans it closed and with each of its overlays open.
 * Returns each flagged node, the scan as text (empty when there are none) and the phases scanned, as far as it got
 * before its story was cleaned up.
 */
export function scanStoryViolations(id: string, Story: ComponentType): Promise<StoryScan> {
  return storyRun(`the axe scan of ${id}`, (current) => scanInTurn(id, Story, current));
}

interface StoryScan {
  violations: StoryViolation[];
  text: string;
  phases: string[];
}

async function scanInTurn(id: string, Story: ComponentType, current: () => boolean): Promise<StoryScan> {
  const violations: StoryViolation[] = [];
  const found: string[] = [];
  const phases: string[] = [];
  const record = (phase: string, findings: GateFinding[]) => {
    phases.push(phase);
    if (findings.length === 0) return;
    found.push(`${phase}:\n${describeFindings(findings)}`);
    for (const finding of findings) violations.push({ phase, rule: finding.undecided ? `undecided ${finding.rule}` : finding.rule, target: finding.target });
  };
  const result = () => ({ violations, text: found.join("\n\n"), phases });
  await parkPointer();
  if (!current()) return result();
  const host = await renderStoryPage(Story);
  await settle();
  if (!current()) return result();
  // A story with popups is scanned again with each one open, so its scans keep the passes the page still shows; a story
  // with none is scanned once, and keeping would only cost it the page's paint snapshots.
  const keepPasses = overlayOpeners(id, host).length > 0 || passingOpeners(host, current).length > 0;
  record("closed", await scan(undefined, { keepPasses }));
  await visitStoryOverlays(id, host, async (phase, openedBy) => {
    record(phase, [...(await scan(undefined, { keepPasses })), ...(openedBy === "trigger" ? tintsOverLivePage() : [])]);
  }, current);
  return result();
}

/**
 * Opens each overlay of a rendered story in turn, calls `visit` while it shows, and closes it: the overlays a trigger with
 * `aria-haspopup` (or a story's `plainOpeners`) opens, then those that open in passing (a tooltip, a hover card). `visit` gets
 * this opener's popups, without any other the story already showed: none when they closed again before it was called.
 * It stops once `current` says the story was cleaned up.
 */
export async function visitStoryOverlays(id: string, host: HTMLElement, visit: (phase: string, openedBy: "trigger" | "passing", popups: Element[]) => Promise<void>, current: () => boolean = () => true): Promise<void> {
  const open = () => [...document.querySelectorAll([openPopupSelector, ...otherPopups.map(({ popup }) => popup)].join(", "))];
  const openers = overlayOpeners(id, host);
  for (const opener of openers) {
    if (!current()) return;
    const before = open();
    await openListed(opener, openers, () => overlayOpeners(id, host), current);
    if (!current()) return;
    await visit(`with "${opener.name}" open`, "trigger", open().filter((popup) => !before.includes(popup)));
    if (!current()) return;
    await closeOverlay();
  }
  // Found afresh after each one closes: a trigger that mounts only while its row is hovered or focused
  // (MessageList's one action bar) is a new element each time, and an element held from before is gone.
  const opened = new Set<string>();
  for (let opener = nextPassingOpener(host, opened, current); opener; opener = nextPassingOpener(host, opened, current)) {
    if (!current()) return;
    const before = open();
    await opener.open();
    await vi.waitFor(() => {
      if (current() && !opener.popup()) throw new Error(`${opener.name} opened nothing`);
    }, waitOptions);
    await settle();
    if (!current()) return;
    const own = open().filter((popup) => !before.includes(popup));
    // The pointer can come to rest on this trigger when the last popup closes, so its own is open before its turn.
    await visit(`with ${opener.name} open`, "passing", own.length === 0 && opener.isOpen() ? opener.popups() : own);
    if (!current()) return;
    await opener.close();
    await vi.waitFor(() => {
      if (current() && opener.popup()) throw new Error(`${opener.name} did not close`);
    }, waitOptions);
    if (passingOpeners(host, current).some(({ key }) => !opened.has(key))) await settle();
  }
}

/**
 * A layer an open overlay lays over a page that stays in use (fixed, covering the window, passing
 * presses through) that paints anything. Its tint lowers the contrast of every text on the page
 * under it, and the scan measures that only in the themes it runs: Ouro's own and the shadcn
 * fixtures held about 5.5:1 under a non-modal sheet's 10% scrim, while spoonjoy-v2's "Change
 * look" button fell from 4.57:1 to 4.21:1 (spoonjoy-v2#770). So any such layer fails, whatever the theme.
 */
export function tintsOverLivePage(): GateFinding[] {
  const findings: GateFinding[] = [];
  for (const element of document.body.querySelectorAll<HTMLElement>("*")) {
    const style = getComputedStyle(element);
    if (style.position !== "fixed" || style.pointerEvents !== "none" || style.visibility === "hidden" || Number(style.opacity) === 0) continue;
    const box = element.getBoundingClientRect();
    if (box.left > 0 || box.top > 0 || box.right < innerWidth || box.bottom < innerHeight) continue;
    const clear = style.backgroundColor === "transparent" || /(?:,|\/)\s*0(?:\.0+)?\)$/.test(style.backgroundColor);
    const paints = !clear || style.backgroundImage !== "none" || (style.backdropFilter || "none") !== "none" || style.filter !== "none";
    if (!paints) continue;
    findings.push({
      rule: "tint-over-live-page",
      impact: "serious",
      help: "A layer over a page that stays in use must paint nothing, so the page keeps its contrast",
      target: element.dataset["ouro"] ? `[data-ouro="${element.dataset["ouro"]}"]` : element.tagName.toLowerCase(),
      summary: `it covers the window, passes presses through, and paints (background ${style.backgroundColor}, opacity ${style.opacity})`,
      undecided: false,
    });
  }
  return findings;
}

/**
 * Moves the real mouse off the test's page, so a story is scanned at rest. Otherwise the mouse
 * stays where the last story's overlay trigger left it, and WebKit sends a mouse move to whatever
 * mounts under it: TimeGrid's slot preview then shows in the "closed" scan. Uses the test kit's
 * own `commands.parkPointer`, which moves the real mouse with Playwright, because `userEvent.hover`
 * with an out-of-viewport position dispatches no event a page can see at this scale, leaving the
 * last tracked spot stale for whatever renders next in its place (ourostack/ouro-ui#3617).
 */
export async function parkPointer(): Promise<void> {
  await commands.parkPointer();
}

/** How long a popup may take to open or close on a loaded CI runner. */
const waitOptions = { timeout: 10_000, interval: 20 };

/** An overlay {@link overlayOpeners} leaves out, with how to open and close it and find it open. */
interface PassingOpener {
  name: string;
  open: () => Promise<void>;
  close: () => Promise<void>;
  popup: () => Element | null;
  /** Whether this trigger's own popup is open. */
  isOpen: () => boolean;
  /** Every popup of its kind that is open. */
  popups: () => Element[];
}

/**
 * The overlays a story shows that no `aria-haspopup` trigger opens, so the shared openers leave
 * them out: each of `otherPopups` in the test kit, which apps' story checks open the same way. The
 * scan opens them too, so a popup of theirs outside every landmark fails like a menu's would.
 */
function passingOpeners(host: HTMLElement, current: () => boolean): (PassingOpener & { key: string })[] {
  const usable = (element: HTMLElement) => isVisible(element) && !element.matches(':disabled, [aria-disabled="true"], [data-disabled]');
  const seen = new Map<string, number>();
  return otherPopups.flatMap(({ kind, trigger, opensOn, popup }) =>
    [...host.querySelectorAll<HTMLElement>(trigger)].filter(usable).map((element) => {
      const label = accessibleName(element);
      const name = `the ${kind} of "${label}"`;
      // The nth trigger of that name, so two alike (each row's "Like") are each opened once.
      const nth = (seen.get(name) ?? 0) + 1;
      seen.set(name, nth);
      // What shows a hover-only trigger: its nearest Ouro ancestors, outermost last, for bringing the trigger back.
      const owners: HTMLElement[] = [];
      for (let owner = element.parentElement?.closest<HTMLElement>("[data-ouro]"); owner; owner = owner.parentElement?.closest<HTMLElement>("[data-ouro]")) owners.push(owner);
      let target = element;
      const matchesIn = (root: HTMLElement) =>
        [...root.querySelectorAll<HTMLElement>(trigger)].filter((candidate) => accessibleName(candidate) === label);
      // Neither matching triggers nor peer owners identify one row after a removal or reorder. A lone row that another of
      // its kind replaces whole reads as its own remount, which this must bring back (#6954), so that one is still taken.
      const scopes = [...owners, host].filter((root) =>
        matchesIn(root).length === 1 && owners.every((owner) =>
          owner === root || !root.contains(owner) ||
          ![...root.querySelectorAll<HTMLElement>("[data-ouro]")].some((candidate) =>
            !candidate.contains(owner) && !owner.contains(candidate),
          ),
        ),
      );
      const findIn = (root: HTMLElement) => {
        const matches = matchesIn(root);
        const candidate = matches[0];
        const owner = candidate?.parentElement?.closest<HTMLElement>("[data-ouro]");
        return matches.length === 1 && candidate && usable(candidate) && (!owners[0] || owner?.dataset["ouro"] === owners[0].dataset["ouro"]) ? candidate : undefined;
      };
      return {
        key: `${name} #${nth}`,
        name,
        open: async () => {
          if (opensOn === "hover") {
            // A bar that auto-hid while the scan opened its other popups takes no pointer events until a pointer moves over
            // it, which the hover's own hit test, refused, never makes (#1856). Only then does the pointer arrive over the
            // trigger's corner first, as a person's does; any other trigger gets the one hover it always had, since the
            // extra move came with two tooltips that did not open in CI (Menu IconTrigger's and a MessageList reaction's).
            // Measured once the trigger is in view: off screen, nothing is at its centre, and a trigger below the fold
            // (a MessageList reaction at 390 px) was taken for a covered one and given the extra move.
            target.scrollIntoView({ block: "nearest", inline: "nearest" });
            // A trigger that mounts only while its owner is hovered is gone once the pointer has moved on; a person
            // brings it back by pointing at the owner again, and a locator for it would only wait out its timeout.
            const bringBack = async () => {
              if (target.isConnected) return;
              const owner = scopes.find((candidate) => candidate.isConnected);
              const take = async (replacement: HTMLElement) => {
                target = replacement;
                target.scrollIntoView({ block: "nearest", inline: "nearest" });
                // A new owner can mount under the pointer before :hover matches. Leave first so
                // Chromium sends pointerenter, but don't leave a live owner holding a bar open.
                if (!owner?.isConnected || owner === host || target.matches(":hover")) await parkPointer();
              };
              const existing = owner && findIn(owner);
              if (existing) {
                await take(existing);
                return;
              }
              if (!owner) return;
              owner.scrollIntoView({ block: "nearest", inline: "nearest" });
              await userEvent.hover(owner, { force: true, position: { x: 1, y: 1 }, timeout: 2_000 }).catch(() => {});
              // The bar mounts a new trigger: a hover on the one from before has no element to find.
              const again = owner.isConnected ? findIn(owner) : undefined;
              if (again) await take(again);
            };
            const nudgeIfCovered = async () => {
              await bringBack();
              if (!target.isConnected) return;
              const atCentre = () => {
                const box = target.getBoundingClientRect();
                return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
              };
              let hit = atCentre();
              // Leaving the last trigger can put the pointer on another one, whose popup then covers this target and stays open
              // under every nudge (ReactionBar/ImageCatalogue): take the pointer off the page until it closes.
              if (hit?.closest(popup)) {
                await parkPointer();
                await vi.waitFor(() => {
                  if (document.querySelector(popup)) throw new Error("the popup covering it did not close");
                }, { ...waitOptions, timeout: 2_000 }).catch(() => {});
                await bringBack();
                if (!target.isConnected) return;
                hit = atCentre();
              }
              // The trigger can still go between this check and the hover's own lookup of it, as Message/Chat's Like did in
              // WebKit (#6230): unbounded, the hover would wait out the test for an element that is gone. A nudge is only a
              // nudge, so one that finds nothing ends, and the hover below, or the next nudge, brings the trigger back.
              if (!hit || !target.contains(hit)) await userEvent.hover(target, { force: true, position: { x: 1, y: 1 }, timeout: 2_000 }).catch(() => {});
            };
            await nudgeIfCovered();
            // A bar auto-hides again while this waits, on a runner slow enough that the real hover below takes longer
            // than the bar's own delay, since nothing but this hover's pointer move is left to hold it open (Toolbar/AutoHide,
            // job 137149132362 and 137140709588, ourostack/ouro-ui#2930): a short hover, re-nudged between tries, recovers from that; one hover given
            // the whole scan's remaining time does not, since a failing actionability wait never itself moves the pointer.
            const deadline = Date.now() + waitOptions.timeout;
            for (;;) {
              if (!current()) return;
              // Never pass a detached element to userEvent.hover: Playwright's selector generator throws
              // TypeError (evaluating 'e.includes') synchronously and would spin until deadline without yielding (#6565).
              if (!target.isConnected) {
                await bringBack();
                if (!target.isConnected) {
                  if (Date.now() >= deadline) throw new Error(`${name} left the page or its identity cannot be established before it could be hovered`);
                  await new Promise((done) => requestAnimationFrame(done));
                  continue;
                }
              }
              try {
                await userEvent.hover(target, { timeout: 2_000 });
                break;
              }
              catch (error) {
                if (!current()) return;
                if (Date.now() >= deadline) throw error;
                await nudgeIfCovered();
              }
            }
          }
          else if (opensOn === "press") await userEvent.click(element);
          else {
            // Focus from the keyboard, as a hover card opens for it; WebKit's Tab skips links by default.
            await userEvent.keyboard("{Shift}");
            element.focus();
          }
        },
        close: async () => {
          // A trigger that mounts only while its row is hovered (MessageList's one bar) may be gone by now: park instead.
          if (opensOn === "hover") await (target.isConnected ? userEvent.unhover(target) : parkPointer());
          if (opensOn === "keyboard focus") element.blur();
          // The key would go to whatever the next story has open.
          if (current()) await userEvent.keyboard("{Escape}");
        },
        popup: () => document.querySelector(popup),
        isOpen: () => (target.isConnected ? target : element).hasAttribute("data-popup-open"),
        popups: () => [...document.querySelectorAll(popup)],
      };
    }),
  );
}

/** The first of {@link passingOpeners} on the page now that `opened` does not hold, which it then holds. */
function nextPassingOpener(host: HTMLElement, opened: Set<string>, current: () => boolean): PassingOpener | undefined {
  const opener = passingOpeners(host, current).find(({ key }) => !opened.has(key));
  if (opener) opened.add(opener.key);
  return opener;
}

/** Renders a story and scans it closed and with each of its overlays open: the findings as text, empty when there are none. */
export async function scanStory(id: string, Story: ComponentType): Promise<string> {
  return (await scanStoryViolations(id, Story)).text;
}
