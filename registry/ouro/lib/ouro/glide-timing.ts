export { glideTiming, moveFrames, widthFrames };

/** The length and easing a glide runs on, read from the theme's base duration and ease-out tokens as `style` sees them; a length that is not a positive time reads as an instant glide. */
function glideTiming(style: CSSStyleDeclaration): { duration: number; easing: string } {
  const text = style.getPropertyValue("--ouro-duration-base").trim();
  const time = Number.parseFloat(text);
  const duration = text.endsWith("ms") ? time : text.endsWith("s") ? time * 1000 : 0;
  // Stryker disable next-line EqualityOperator: a duration of exactly 0 reads 0 either way
  return { duration: duration > 0 ? duration : 0, easing: style.getPropertyValue("--ouro-ease-out").trim() || "ease-out" };
}

/** The keyframes that carry a box from the width it had to the one it has, or undefined for a difference under half a pixel. */
function widthFrames(before: number, after: number): Keyframe[] | undefined {
  return Math.abs(before - after) >= 0.5 ? [{ width: `${before}px` }, { width: `${after}px` }] : undefined;
}

/** The keyframes that carry a box from where it was (`dx`, `dy` away from where it is now) to where it is, or undefined for a move under half a pixel on both axes. */
function moveFrames(dx: number, dy: number): Keyframe[] | undefined {
  return Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5 ? [{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }] : undefined;
}
