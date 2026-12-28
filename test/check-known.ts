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
}

/** The rules whose findings depend on how the text wraps. A host's fonts break lines differently, so these are judged only on Linux, where CI's baseline comes from. */
export const textWrapRules: readonly string[] = ["lone-word", "overlap", "narrow-heading", "clipped-text", "wrapped-short-line"];

/** Whether a rule is judged on this host: every rule is, except the text-wrap rules off Linux, which neither count as a finding nor as a stale entry there. */
export function judgedOn(rule: string, platform: string): boolean {
  return platform === "linux" || !textWrapRules.includes(rule);
}

/** The entries for a story in one run: the Ouro-theme run takes those with no theme, a fixture's run takes its own. */
export function knownFor(entries: readonly KnownFinding[], story: string, theme?: string): KnownFinding[] {
  return entries.filter((entry) => entry.story === story && entry.theme === theme);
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



export const knownFindings: KnownFinding[] = [
  {
    story: "EditSheet/DiscardPrompt",
    rule: "unbidden-ring",
    issue: 5008,
    reason:
      "The discard prompt's focused control draws its focus ring after script moved focus, with no key pressed; it stays until the ring draws only for keyboard focus.",
    sometimes: true,
  },
  {
    story: "Composer/EmojiTokens",
    rule: "near-miss",
    issue: 3286,
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "MessageList/Conversation",
    rule: "near-miss",
    issue: 3286,
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); which pair of surfaces trips the 1px-to-6px near-miss gap, or whether any does, shifts run to run, so the story shows it only sometimes.",
    sometimes: true,
  },
  {
    story: "MessageList/Live",
    rule: "near-miss",
    issue: 3286,
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); which pair of surfaces trips the 1px-to-6px near-miss gap, or whether any does, shifts run to run, so the story shows it only sometimes.",
    sometimes: true,
  },
  {
    story: "ThreadLayout/Default",
    rule: "near-miss",
    issue: 3286,
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); which pair of surfaces trips the 1px-to-6px near-miss gap, or whether any does, shifts run to run, so the story shows it only sometimes.",
    sometimes: true,
  },
  {
    story: "ThreadLayout/Narrow",
    rule: "near-miss",
    issue: 3286,
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); which pair of surfaces trips the 1px-to-6px near-miss gap, or whether any does, shifts run to run, so the story shows it only sometimes.",
    sometimes: true,
  },
  {
    story: "Attachment/OpensInApp",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "Badge/StatusDots",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "Badge/Tones",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "Button/InContext",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "ConversationFind/NoMatches",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "NavigationRail/IconsOnly",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "SnapPip/ControlledCorner",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "Attachment/Files",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "Attachment/Kinds",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "Attachment/Removable",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "Attachment/Preview",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "Badge/InContext",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "Heading/RecipeCard",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "MediaTile/GridOfFour",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "NavigationRail/LongLabels",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "NavigationRail/Overflow",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "NavigationRail/Playground",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "NavigationRail/Views",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "TextArea/Composer",
    rule: "near-miss",
    issue: 3286,
    theme: "nova",
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
  },
  {
    story: "ThemePicker/InPopover",
    rule: "corners-nest",
    issue: 7505,
    theme: "nova",
    reason:
      "At 2560px the trigger's wordmark tile touches the button's top and bottom edges, so it takes a horizontal inset but no vertical one; a circular radius cannot match the button's corner on both axes. It stays until the tile's height is set from the button's.",
  },
  {
    story: "Attachment/Preview",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "Avatar/Group",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "Avatar/NameLoading",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "Avatar/Shapes",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "Card/InAChatBubble",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "ColorSchemeToggle/InContext",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "ColorSchemeToggle/Segmented",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "Combobox/Highlighted",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "Combobox/People",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "Lightbox/ChatMosaic",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "MessageList/LongConversation",
    rule: "corners-nest",
    issue: 7505,
    sometimes: true,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "MessageList/ReadingWidth",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "NavigationRail/IconsOnly",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "NavigationRail/LongLabels",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "NavigationRail/Overflow",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "NavigationRail/Playground",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "NavigationRail/Views",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "ReadReceipt/InAChat",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "SegmentedControl/InContext",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "SegmentedControl/Playground",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "SegmentedControl/States",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "TextArea/Composer",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "ThreadLayout/Default",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "Toaster/AtTheTop",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "TypingIndicator/Writers",
    rule: "corners-nest",
    issue: 7505,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "MessageList/LongConversation",
    rule: "near-miss",
    issue: 3286,
    sometimes: true,
    reason:
      "The Find field and its button sit 0.8px apart at 390px in a run's layout, and not in another's, with nothing changed; the demo's spacing is tracked with the other near-misses.",
  },
];

/**
 * The corners the paint sweep (test/paint/stories.test.tsx, `pnpm test:paint`) finds and can't pass yet. A list of its own,
 * because the sweep over every story in test/stories.test.tsx never reads the pixels, so an entry there would always be stale.
 */
export const knownPaint: KnownFinding[] = [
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
    sometimes: true,
    reason:
      "Where corner-shape is missing, a line 6 levels from its background runs down a chip's start edge past its corner. Chromium shows it in the dark theme and WebKit does not.",
  },
  {
    story: "ConversationList/RowMenu",
    rule: "squircle-paint",
    issue: 4682,
    sometimes: true,
    reason:
      "Where corner-shape is missing, the menu's shadow follows the smaller circle the fallback holds the host to, not the squircle, so it shows past the corner; #4682 tracks the gap. Chromium shows it and WebKit does not.",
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
    sometimes: true,
    reason:
      "Where corner-shape is missing, the glass rim follows the smaller circle the fallback holds the host to, not the squircle, so it shows past the corner; #4682 tracks the gap. Chromium shows it and WebKit does not.",
  },
  {
    story: "SegmentedControl/Glass",
    rule: "squircle-paint",
    issue: 4682,
    reason:
      "Where corner-shape is missing, the glass highlight follows the smaller circle the fallback holds the host to, not the squircle, so it shows past the corner; #4682 tracks the gap.",
  },
  {
    story: "TimeGrid/LocaleArabic",
    rule: "squircle-paint",
    issue: 7519,
    reason:
      "Where corner-shape is missing, the fallback reads border-inline-start as the left border in a right-to-left page, so an event's focus ring sits off centre and shows past its corner.",
  },
];
