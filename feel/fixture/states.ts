/** The states a person puts a control in, each drawn without input by turning its pseudo-classes into classes. */
export type CornerState = "rest" | "hover" | "focus" | "active" | "disabled";

/**
 * The stylesheet `text` with `state`'s pseudo-classes as classes, so `.ouro-feel-hover` on a control draws what `:hover` would,
 * in any engine and with no pointer. Active is pressed under a pointer, so it is hover too.
 */
export function stateCss(text: string, state: CornerState): string {
  if (state === "hover") return text.replaceAll(":hover", ".ouro-feel-hover");
  if (state === "focus") return text.replace(/:focus(-visible)?(?![-\w])/g, ".ouro-feel-focus");
  if (state === "active") return text.replaceAll(":hover", ".ouro-feel-hover").replace(/:active(?![-\w])/g, ".ouro-feel-active");
  return text;
}
