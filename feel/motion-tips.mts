/** What a look saw of a tooltip: what it says, and the control it is of when that could be told. */
export type TipOf = { says: string; words: string; trigger?: { name: string; look: string; off: boolean; own: boolean } };
/**
 * Whether two looks saw one tooltip: the same words on the same control, in the same state. A control that kept its name
 * from a fresh page is the same one with new words (a reaction whose count changed); any other is only while it says the
 * same. One whose control the page could not tell is never one whose control it could.
 */
export const sameTip = (a: TipOf, b: TipOf): boolean => a.says === b.says && (a.trigger && b.trigger
  ? a.trigger.name === b.trigger.name && a.trigger.off === b.trigger.off && ((a.trigger.own && b.trigger.own) || a.trigger.look === b.trigger.look)
  : !a.trigger && !b.trigger);
