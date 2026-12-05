export interface KnownChrome {
  /** The story's id, as Storybook names it (`Card/Basic`). */
  story: string;
  /** The measure that faults it. */
  measure: string;
  /** The open issue that tracks it (`ourostack/ouro-ui`). */
  issue: number;
  /** What is on screen and why it stays. */
  reason: string;
}

/**
 * Chrome findings in a story that stay for now. test/feel-chrome-craft.test.tsx fails a finding not listed here and an
 * entry no finding matches, so a fixed story leaves the list with its fix.
 */
export const knownChrome: readonly KnownChrome[] = [];
