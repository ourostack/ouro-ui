export interface KnownModalBody {
  /** The story's id, as Storybook names it (`Dialog/Basic`). */
  story: string;
  /** The opener's accessible name, whose modal shows the finding. */
  opener: string;
  /** The open issue that tracks it (`ourostack/ouro-ui`). */
  issue: number;
  /** What is on screen and why it stays. */
  reason: string;
}

/**
 * Open modals whose body Ouro Feel's modal-body check faults and that stay for now. test/feel-modal-body.test.tsx fails a
 * finding not listed here and an entry no finding matches, so a fixed body leaves the list with its fix.
 */
export const knownModalBodies: readonly KnownModalBody[] = [];
