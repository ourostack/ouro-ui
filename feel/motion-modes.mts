// Which motion attempts a measure is judged on, and so which motion preferences a gated sweep needs to run.

export type MotionMode = "normal" | "reduced";
export type Interaction = "exercise" | "frequent" | "gesture";

/**
 * Whether an attempt in this motion preference and interaction says nothing about a measure: a settle is not judged under
 * reduced motion, where it lands at once, nor is a picture that changes at once; reduced-motion checks are not judged in normal motion; the keyboard measure
 * needs an exercise, the frequent one the frequent interaction, and the gesture ones a gesture.
 */
export function notApplicable(attempt: { motion: MotionMode; interaction: Interaction }, measure: string): boolean {
  return (measure === "motionReduced" && attempt.motion === "normal") ||
    ((measure === "motionSettleJumps" || measure === "motionHardCuts") && attempt.motion === "reduced") ||
    (measure === "motionKeyboard" && attempt.interaction !== "exercise") ||
    (measure === "motionFrequent" && attempt.interaction !== "frequent") ||
    ((measure === "motionGesture" || measure === "motionInterruption") && attempt.interaction !== "gesture");
}

const MODES: readonly MotionMode[] = ["normal", "reduced"];
const INTERACTIONS: readonly Interaction[] = ["exercise", "frequent", "gesture"];

/**
 * The motion preferences a sweep runs: both without a gate, and with one only those some gated measure is judged in, so a
 * gate on motionSettleJumps alone runs normal motion and spends nothing on reduced-motion attempts it never judges.
 */
export function sweptModes(gate: readonly string[]): MotionMode[] {
  if (gate.length === 0) return [...MODES];
  return MODES.filter((motion) => gate.some((measure) => INTERACTIONS.some((interaction) => !notApplicable({ motion, interaction }, measure))));
}

/** An attempt as the gate's proof reads it: its motion preference, and whether it measured. */
type Tried = { motion: MotionMode; error?: string; result?: unknown };

/**
 * The motion preferences a story's gated attempts ran in but did not measure: every attempt in that preference errored or
 * returned nothing. A story whose reduced pass a deadline cut off is unproven with reduced motion, however its normal pass
 * went.
 */
export function modesUnproven(tries: readonly Tried[]): MotionMode[] {
  return MODES.filter((motion) => {
    const inMode = tries.filter((attempt) => attempt.motion === motion);
    return inMode.length > 0 && inMode.every((attempt) => attempt.error || !attempt.result);
  });
}

/**
 * The motion preferences some story of a component was gated in that none of its stories measured, so the gate proves
 * nothing for the component there: normal results alone never stand for reduced motion, or the other way round.
 */
export function componentModesUnproven(stories: readonly (readonly Tried[])[]): MotionMode[] {
  return MODES.filter((motion) => stories.some((tries) => tries.some((attempt) => attempt.motion === motion)) &&
    stories.every((tries) => !tries.some((attempt) => attempt.motion === motion && !attempt.error && !!attempt.result)));
}
