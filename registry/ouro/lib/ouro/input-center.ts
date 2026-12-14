export { centerInput };

// Measures a font's vertical cap-height bias inside its line box, once per computed font string,
// so untrimmed single-line inputs sit optically centred on every engine without clipping descenders.

const cache = new Map<string, number>();
let ctx: CanvasRenderingContext2D | null | undefined;

/**
 * Shifts a single-line `<input>`'s vertical padding via `--ouro-input-pt` or `--ouro-input-pb`
 * when its font sits more than half a device pixel off centre (macOS Chromium SF Pro, Windows
 * Segoe UI), leaving already-centred engines (macOS WebKit "Ouro Text", Linux CI) untouched and
 * descenders whole.
 *
 * @internal
 */
function centerInput(el: Element | null): void {
  if (!el || el.tagName !== "INPUT") return;
  const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(el);
  const font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
  let bias = cache.get(font);
  if (bias === undefined) {
    ctx ??= document.createElement("canvas").getContext("2d")!;
    ctx.font = font;
    const m = ctx.measureText("H");
    bias = (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent - m.actualBoundingBoxAscent) / 2;
    cache.set(font, bias);
  }
  const { style } = el as HTMLElement;
  const scaled = bias * (window.devicePixelRatio || 1);
  style.setProperty("--ouro-input-pt", scaled < -0.5 ? `${-bias * 2}px` : "");
  style.setProperty("--ouro-input-pb", scaled > 0.5 ? `${bias * 2}px` : "");
}
