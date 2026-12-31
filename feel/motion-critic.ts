/** Motion violation counts are always judged against zero, never a case's budget. */
export const MOTION_COUNTS = new Set(["motionProperties", "motionDurations", "motionEasing", "motionFrequent", "motionReduced", "motionKeyboard", "motionGesture", "motionInterruption", "motionSettleJumps", "motionHardCuts"]);

/** Returns the fixed limit for a motion violation count, or the case's own limit for another measure. */
export function motionLimit(name: string, limit: number | undefined): number | undefined {
  return MOTION_COUNTS.has(name) ? 0 : limit;
}
