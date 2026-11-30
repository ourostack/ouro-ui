/** The states a person puts a control in, each drawn without input by turning its pseudo-classes into classes. */
export type CornerState = "rest" | "hover" | "focus" | "active" | "disabled";

/**
 * The stylesheet `text` with `state`'s pseudo-classes as classes, so `.ouro-feel-hover` on a control draws what `:hover` would,
 * in any engine and with no pointer. Active is pressed under a pointer, so it is hover too.
 */
export function stateCss(text: string, state: CornerState): string {
  // A colon after a backslash is part of a class name (Tailwind's `active\:…` variants), and `(hover:hover)` is a media
  // feature: neither is a pseudo-class.
  const hover = (css: string) => css.replace(/(?<!\\|\((?:any-)?hover\s*):hover(?![-\w])/g, ".ouro-feel-hover");
  if (state === "hover") return hover(text);
  if (state === "focus") return text.replace(/(?<!\\):focus(-visible)?(?![-\w])/g, ".ouro-feel-focus");
  if (state === "active") return hover(text).replace(/(?<!\\):active(?![-\w])/g, ".ouro-feel-active");
  return text;
}
