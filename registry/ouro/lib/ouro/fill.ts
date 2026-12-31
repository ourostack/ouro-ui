import type { CSSProperties } from "react";

export { fillColors, fillStyle };
export type { FillColors };

/** What to draw on a colour of the app's own, each as `#rrggbb` in lower case. @internal */
interface FillColors {
  /** The colour itself; with more contrast, a shade of it when the words need one. */
  fill: string;
  words: "#000000" | "#ffffff";
  hover: string;
  pressed: string;
}

const light = (rgb: readonly number[]): number => {
  const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
/** `percent` of the way to `end`, rounded half up. */
const toward = (rgb: readonly number[], end: number, percent: number): number[] =>
  rgb.map((c) => Math.floor((c * (100 - percent) + end * percent + 50) / 100));
const hex = (rgb: readonly number[]): string => `#${rgb.map((c) => c.toString(16).padStart(2, "0")).join("")}`;

/**
 * The words on `fill`, black or white, and its shades under a pointer and held down, or `undefined` when `fill` isn't
 * `#rrggbb`. A port of Ouro UI core's `fillColors`, which every kit has: contrast is in 64-bit floats and the rest in
 * whole numbers, so all of them give the same colours.
 *
 * @internal
 * @example
 * fillColors("#4eac63"); // { fill: "#4eac63", words: "#000000", hover: "#489e5b", pressed: "#429053" }
 * @claim "A port of Ouro UI core's" scripts/core-screen.test.mjs verify:testExists(scripts/core-screen.test.mjs::Item's fill gives the colours core's fillColors gives, in every shared case and across the colour cube)
 */
function fillColors(fill: string, moreContrast = false): FillColors | undefined {
  if (!/^#[0-9a-f]{6}$/i.test(fill)) return undefined;
  const given = [1, 3, 5].map((i) => parseInt(fill.slice(i, i + 2), 16));
  const white = 1.05 / (light(given) + 0.05) >= (light(given) + 0.05) / 0.05;
  const contrast = (rgb: readonly number[]): number => (white ? 1.05 / (light(rgb) + 0.05) : (light(rgb) + 0.05) / 0.05);
  const [wordsEnd, farEnd] = white ? [255, 0] : [0, 255];
  const least = moreContrast ? 7 : 4.5;
  let base = given;
  for (let percent = 1; contrast(base) < least; percent++) base = toward(given, farEnd, percent);
  // Toward the words, which shows on black and white too, unless they would stop being readable.
  const end = contrast(toward(base, wordsEnd, 16)) >= least ? wordsEnd : farEnd;
  return { fill: hex(base), words: white ? "#ffffff" : "#000000", hover: hex(toward(base, end, 8)), pressed: hex(toward(base, end, 16)) };
}

/**
 * The variables the `ouro-fill` utility (ouro-base.css) reads, for an element's `style`, or `undefined` when `fill`
 * isn't `#rrggbb`. It holds the shades for more contrast too, and the stylesheet picks, so the server's HTML is right.
 *
 * @internal
 * @example
 * <div className="not-forced-colors:ouro-fill" style={fillStyle("#4eac63")}>…</div>
 */
function fillStyle(fill: string): CSSProperties | undefined {
  const colors = fillColors(fill);
  if (!colors) return undefined;
  const more = fillColors(fill, true)!;
  return {
    "--ouro-fill-w": colors.words,
    "--ouro-fill-c": colors.fill,
    "--ouro-fill-h": colors.hover,
    "--ouro-fill-p": colors.pressed,
    "--ouro-fill-mc": more.fill,
    "--ouro-fill-mh": more.hover,
    "--ouro-fill-mp": more.pressed,
  } as CSSProperties;
}
