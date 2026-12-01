// Ouro check's findings in the stories that are known, each with the rule, the story, why it stays and the open issue that
// tracks it. test/stories.test.tsx runs Ouro check's in-page rules over every story (test/check-story.ts) and fails on any
// finding not listed here, and on an entry no finding matches any more, so a fixed finding leaves this list with its fix.
// Each entry is a story and a rule, whatever its size or scheme: the story shows the state, and the reason says what is on
// screen. test/check-known.test.ts fails an entry with no positive issue number or no reason.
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
    story: "Emoji/Placeholder",
    rule: "broken-image",
    issue: 1959,
    reason: "The story shows the picture that fails to load on purpose, to show the placeholder that stands in for it.",
  },
  {
    story: "Heading/Display",
    rule: "narrow-heading",
    issue: 1959,
    reason: "The story holds the display headline to 16ch on purpose, to show it wrap onto two balanced lines.",
  },
  {
    story: "ItemGroup/InContext",
    rule: "lone-word",
    issue: 1955,
    reason: "The Revoke button sits beside a row's text, centred on it, so the check reads it as a line of its own; the text above it wraps pretty.",
  },
  {
    story: "Message/Chat",
    rule: "overlap",
    issue: 1957,
    reason:
      "The list's hover bar, whose Like button is a thumbs-up, shows over the first message's text on some CI runs at this width, as though a pointer rested on that row. A stale pointer position was one cause, fixed; the failure record names what was hovered and focused, for the other (#1957).",
    sometimes: true,
  },
  {
    story: "Message/ChatRaised",
    rule: "overlap",
    issue: 1957,
    reason:
      "The same conversation as Message/Chat with raised bubbles, so the same hover bar shows over the first message on some CI runs (#1957).",
    sometimes: true,
  },
  {
    story: "Message/Thread",
    rule: "overlap",
    issue: 3337,
    reason:
      "The same hover-bar overlap as Message/Chat, sighted on this standalone Message (added after #2177, neither hovered nor focused). It renders its own inline bar, never MessageList's layered one row-hover.ts tracks, so #2177's pointer-position fix could not reach it: a third sighting of the still-open second path, not a stale pointer (#3337, #1957).",
    sometimes: true,
  },
  {
    story: "NavigationRail/LongLabels",
    rule: "lone-word",
    issue: 1955,
    reason: "The label that is longer than two lines is cut with an ellipsis on purpose, so its hidden lines end on a piece of a word; the story shows exactly that.",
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
    story: "TabBar/InContext",
    rule: "near-miss",
    issue: 3286,
    reason:
      "Two surfaces in the story sit closer than the minimum gap without touching (a demo's own spacing); the story shows exactly that until the demo's spacing is fixed.",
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
    issue: 4077,
    theme: "nova",
    reason:
      "At 2560px the trigger's wordmark tile touches the button's top and bottom edges, so it takes a horizontal inset but no vertical one; a circular radius cannot match the button's corner on both axes. It stays until the tile's height is set from the button's.",
  },
  {
    story: "Attachment/Preview",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "Avatar/Group",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "Avatar/NameLoading",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "Avatar/Shapes",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "Card/InAChatBubble",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "ColorSchemeToggle/InContext",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "ColorSchemeToggle/Segmented",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "Combobox/Highlighted",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "Combobox/People",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "Lightbox/ChatMosaic",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "MessageList/LongConversation",
    rule: "corners-nest",
    issue: 4077,
    sometimes: true,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "MessageList/ReadingWidth",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "NavigationRail/IconsOnly",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "NavigationRail/LongLabels",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "NavigationRail/Overflow",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "NavigationRail/Playground",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "NavigationRail/Views",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "ReadReceipt/InAChat",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "SegmentedControl/InContext",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "SegmentedControl/Playground",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "SegmentedControl/States",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "TextArea/Composer",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "ThreadLayout/Default",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "Toaster/AtTheTop",
    rule: "corners-nest",
    issue: 4077,
    reason:
      "A painted corner inside a rounded surface does not take the outer radius less the inset, or is square where the surface is rounded; the rule found it once the story sweep began running the corner checks, and it stays until the component's corner is fixed.",
  },
  {
    story: "TypingIndicator/Writers",
    rule: "corners-nest",
    issue: 4077,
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
  {
    story: "Card/SizesAndVariants",
    rule: "ring-nest",
    issue: 4964,
    reason:
      "A button's focus ring reaches past a Card footer that clips it, so the ring is cut at an edge; the focus-ring pass of the corner checks found it, and it stays until the container is padded or its clip removed. It shows in some browsers and not others, so a run without it is no sign it was fixed.",
    sometimes: true,
  },
  {
    story: "QueueDock/InAConversation",
    rule: "ring-nest",
    issue: 4965,
    reason:
      "A button's focus ring reaches past a QueueDock list that clips it, so the ring is cut at an edge; the focus-ring pass of the corner checks found it, and it stays until the container is padded or its clip removed. It shows in some browsers and not others, so a run without it is no sign it was fixed.",
    sometimes: true,
  },
  {
    story: "QueueDock/LongMessage",
    rule: "ring-nest",
    issue: 4965,
    reason:
      "A button's focus ring reaches past a QueueDock list that clips it, so the ring is cut at an edge; the focus-ring pass of the corner checks found it, and it stays until the container is padded or its clip removed. It shows in some browsers and not others, so a run without it is no sign it was fixed.",
    sometimes: true,
  },
  {
    story: "QueueDock/Playground",
    rule: "ring-nest",
    issue: 4965,
    reason:
      "A button's focus ring reaches past a QueueDock list that clips it, so the ring is cut at an edge; the focus-ring pass of the corner checks found it, and it stays until the container is padded or its clip removed. It shows in some browsers and not others, so a run without it is no sign it was fixed.",
    sometimes: true,
  },
  {
    story: "Sidebar/Collapsed",
    rule: "ring-nest",
    issue: 4966,
    reason:
      "A button's focus ring reaches past the Sidebar's scroll area that clips it, so the ring is cut at an edge; the focus-ring pass of the corner checks found it, and it stays until the container is padded or its clip removed. It shows in some browsers and not others, so a run without it is no sign it was fixed.",
    sometimes: true,
  },
  {
    story: "Sidebar/InContext",
    rule: "ring-nest",
    issue: 4966,
    reason:
      "A button's focus ring reaches past the Sidebar's scroll area that clips it, so the ring is cut at an edge; the focus-ring pass of the corner checks found it, and it stays until the container is padded or its clip removed. It shows in some browsers and not others, so a run without it is no sign it was fixed.",
    sometimes: true,
  },
  {
    story: "Sidebar/Items",
    rule: "ring-nest",
    issue: 4966,
    reason:
      "A button's focus ring reaches past the Sidebar's scroll area that clips it, so the ring is cut at an edge; the focus-ring pass of the corner checks found it, and it stays until the container is padded or its clip removed. It shows in some browsers and not others, so a run without it is no sign it was fixed.",
    sometimes: true,
  },
  {
    story: "Sidebar/Playground",
    rule: "ring-nest",
    issue: 4966,
    reason:
      "A button's focus ring reaches past the Sidebar's scroll area that clips it, so the ring is cut at an edge; the focus-ring pass of the corner checks found it, and it stays until the container is padded or its clip removed. It shows in some browsers and not others, so a run without it is no sign it was fixed.",
    sometimes: true,
  },
  {
    story: "Sidebar/StatusBadges",
    rule: "ring-nest",
    issue: 4966,
    reason:
      "A button's focus ring reaches past the Sidebar's scroll area that clips it, so the ring is cut at an edge; the focus-ring pass of the corner checks found it, and it stays until the container is padded or its clip removed. It shows in some browsers and not others, so a run without it is no sign it was fixed.",
    sometimes: true,
  },
  {
    story: "Skeleton/LongScroller",
    rule: "ring-nest",
    issue: 4967,
    reason:
      "A button's focus ring reaches past the story's scroller that clips it, so the ring is cut at an edge; the focus-ring pass of the corner checks found it, and it stays until the container is padded or its clip removed. It shows in some browsers and not others, so a run without it is no sign it was fixed.",
    sometimes: true,
  },
  {
    story: "Skeleton/LongScrollerStill",
    rule: "ring-nest",
    issue: 4967,
    reason:
      "A button's focus ring reaches past the story's scroller that clips it, so the ring is cut at an edge; the focus-ring pass of the corner checks found it, and it stays until the container is padded or its clip removed. It shows in some browsers and not others, so a run without it is no sign it was fixed.",
    sometimes: true,
  },
  {
    story: "Reorderable/ScrollsInPlace",
    rule: "ring-nest",
    theme: "nova",
    issue: 4968,
    reason:
      "A button's focus ring reaches past the story's scroller that clips it, so the ring is cut at an edge; the focus-ring pass of the corner checks found it, and it stays until the container is padded or its clip removed. It shows in some browsers and not others, so a run without it is no sign it was fixed.",
    sometimes: true,
  },
  {
    story: "ToggleGroup/ScrollingPills",
    rule: "ring-nest",
    issue: 4969,
    reason:
      "A button's focus ring reaches past the story's scroller that clips it, so the ring is cut at an edge; the focus-ring pass of the corner checks found it, and it stays until the container is padded or its clip removed. It shows in some browsers and not others, so a run without it is no sign it was fixed.",
    sometimes: true,
  },
];
