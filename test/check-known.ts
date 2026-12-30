// Ouro check's findings in the stories that are known, each with the rule, the story, why it stays and the open issue that
// tracks it. test/stories.test.tsx runs Ouro check's in-page rules over every story (test/check-story.ts) and fails on any
// finding not listed here, and on an entry no finding matches any more, so a fixed finding leaves this list with its fix.
// Each entry is a story and a rule, whatever its size or scheme: the story shows the state, and the reason says what is on
// screen. test/check-known.test.ts fails an entry with no positive issue number or no reason.
// A state a story shows on purpose doesn't go here: put `data-ouro-allow="<rule>"` and `data-ouro-allow-why="<reason>"` on the
// element in the story, as an app would, so this list holds only what a fix would remove.
// test/themes/nova-check.test.tsx runs the same rules under shadcn's nova theme (test/check-sweep.ts); its entries carry
// `theme: "nova"`. An entry with no theme is the Ouro-theme run's: the nova run waives it too, since the story shows the
// same state whatever the theme, but doesn't require it, since the nova run checks other sizes (sweepVerdict).

export interface KnownFinding {
  /** The story's id, as Storybook names it (`Button/Disabled`). */
  story: string;
  /** The rule Ouro check reports (registry/ouro/check). */
  rule: string;
  /** The open issue that tracks this finding (`ourostack/ouro-ui`). */
  issue: number;
  /** Why the finding stays, and what would have to change for it to go. */
  reason: string;
  /** The third-party theme fixture (test/theme-fixtures/<name>.css) whose run shows the finding; absent for the Ouro theme. */
  theme?: string;
  /**
   * The finding shows on some runs and not others with nothing changed (a few pixels that depend on timing), so a run
   * without it is no sign it was fixed. Its reason says why; a new finding of another rule in the story still fails.
   */
  sometimes?: true;
  /** The only browser that shows the finding, every time; the other must not show it. Absent when both do. Only the paint sweep reads it, so only `knownPaint` takes it. */
  browser?: "chromium" | "webkit";
}

/** The rules whose findings depend on how the text wraps. A host's fonts break lines differently, so these are judged only on Linux, where CI's baseline comes from. */
export const textWrapRules: readonly string[] = ["early-break", "overlap", "narrow-heading", "clipped-text", "wrapped-short-line"];

/** Whether a rule is judged on this host: every rule is, except the text-wrap rules off Linux, which neither count as a finding nor as a stale entry there. */
export function judgedOn(rule: string, platform: string): boolean {
  return platform === "linux" || !textWrapRules.includes(rule);
}

/**
 * The entries for a story in one run: the Ouro-theme run takes those with no theme, a fixture's run takes its own, and a
 * run in a browser takes those of that browser and those of both.
 */
export function knownFor(entries: readonly KnownFinding[], story: string, theme?: string, browser?: string): KnownFinding[] {
  return entries.filter((entry) => entry.story === story && entry.theme === theme && (!entry.browser || entry.browser === browser));
}

/**
 * A sweep's verdict: the findings no entry waives, and the run's own entries no finding matches any more. `inherited` are
 * another run's entries for the story (the Ouro-theme run's, for a fixture's run): they waive a finding of their rule, but
 * one that doesn't show here is no sign it was fixed, since that run checks other sizes.
 */
export function sweepVerdict<F extends { rule: string }>(
  found: readonly F[],
  own: readonly KnownFinding[],
  inherited: readonly KnownFinding[] = [],
): { unknown: F[]; stale: KnownFinding[] } {
  const waived = [...own, ...inherited];
  return { unknown: found.filter((finding) => !waived.some((entry) => entry.rule === finding.rule)), stale: staleEntries(own, found) };
}

/** The entries a run's findings no longer match, which a fix should remove: every entry with no finding of its rule, except one that shows only sometimes. */
export function staleEntries(known: readonly KnownFinding[], found: readonly { rule: string }[]): KnownFinding[] {
  return known.filter((entry) => !entry.sometimes && !found.some((finding) => finding.rule === entry.rule));
}

/** The problems with each entry: a missing or non-positive issue number, or an empty reason. Empty when every entry is complete. */
export function knownProblems(entries: readonly KnownFinding[]): string[] {
  return entries.flatMap(({ story, rule, issue, reason }) => {
    const name = `${story} (${rule})`;
    return [
      ...(Number.isInteger(issue) && issue > 0 ? [] : [`${name}: issue must be a positive issue number, got ${String(issue)}`]),
      ...(reason?.trim() ? [] : [`${name}: no reason`]),
    ];
  });
}



export const knownFindings: (KnownFinding & { browser?: never })[] = [];

/**
 * The corners the paint sweep (test/paint/stories.test.tsx, `pnpm test:paint`) finds and can't pass yet. A list of its own,
 * because the sweep over every story in test/stories.test.tsx never reads the pixels, so an entry there would always be stale.
 */
export const knownPaint: KnownFinding[] = [
  {
    story: "Avatar/OutOfOffice",
    rule: "squircle-paint",
    issue: 7526,
    reason:
      "Where corner-shape is missing, the clip path paints the strip between the avatar's squircle and its box inside the notch for its mark, so a hairline crosses the gap round it.",
  },
  {
    story: "Avatar/Presence",
    rule: "squircle-paint",
    issue: 7526,
    reason:
      "Where corner-shape is missing, the clip path paints the strip between the avatar's squircle and its box inside the presence notch, so a hairline crosses the gap round the dot.",
  },
  {
    story: "Combobox/SelectedDetails",
    rule: "squircle-paint",
    issue: 7526,
    browser: "chromium",
    reason:
      "Where corner-shape is missing, a line 6 levels from its background runs down a chip's start edge past its corner. It shows in the dark theme.",
  },
  {
    story: "ConversationList/RowMenu",
    rule: "squircle-paint",
    issue: 4682,
    browser: "chromium",
    reason:
      "Where corner-shape is missing, the menu's shadow follows the smaller circle the fallback holds the host to, not the squircle, so it shows past the corner; #4682 tracks the gap.",
  },
  {
    story: "Inspector/InContext",
    rule: "squircle-paint",
    issue: 4682,
    reason:
      "Where corner-shape is missing, the panel's shadow follows the smaller circle the fallback holds the host to, not the squircle, so it shows past the corner; #4682 tracks the gap.",
  },
  {
    story: "Popover/Glass",
    rule: "squircle-paint",
    issue: 4682,
    browser: "chromium",
    reason:
      "Where corner-shape is missing, the glass rim follows the smaller circle the fallback holds the host to, not the squircle, so it shows past the corner; #4682 tracks the gap.",
  },
  {
    story: "SegmentedControl/Glass",
    rule: "squircle-paint",
    issue: 4682,
    reason:
      "Where corner-shape is missing, the glass highlight follows the smaller circle the fallback holds the host to, not the squircle, so it shows past the corner; #4682 tracks the gap.",
  },
];
