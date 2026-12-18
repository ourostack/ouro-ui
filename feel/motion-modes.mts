// Which motion attempts a measure is judged on, and so which motion preferences a gated sweep needs to run.

export type MotionMode = "normal" | "reduced";
export type Interaction = "exercise" | "frequent" | "gesture";

/**
 * Whether an attempt in this motion preference and interaction says nothing about a measure: a settle is not judged under
 * reduced motion, where it lands at once; reduced-motion checks are not judged in normal motion; the keyboard measure
 * needs an exercise, the frequent one the frequent interaction, and the gesture ones a gesture.
 */
export function notApplicable(attempt: { motion: MotionMode; interaction: Interaction }, measure: string): boolean {
  return (measure === "motionReduced" && attempt.motion === "normal") ||
    (measure === "motionSettleJumps" && attempt.motion === "reduced") ||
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
