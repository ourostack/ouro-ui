export { glideTiming };

/** The length and easing a glide runs on, read from the theme's base duration and ease-out tokens as `style` sees them; a length that is not a positive time reads 0, so nothing glides. */
function glideTiming(style: CSSStyleDeclaration): { duration: number; easing: string } {
  const text = style.getPropertyValue("--ouro-duration-base").trim();
  const time = Number.parseFloat(text);
  const duration = text.endsWith("ms") ? time : text.endsWith("s") ? time * 1000 : 0;
  return { duration: duration > 0 ? duration : 0, easing: style.getPropertyValue("--ouro-ease-out").trim() || "ease-out" };
}
