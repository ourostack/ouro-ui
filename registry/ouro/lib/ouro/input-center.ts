export { centerInput };

// Measures a font's vertical cap-height bias inside its line box, once per computed font string,
// so untrimmed single-line inputs sit optically centred on every engine without clipping descenders.
// Reads batch into a microtask after React's synchronous commit so mounting never interleaves
// style reads with DOM writes (test/mount-reads.test.tsx).

const cache = new Map<string, number>();
const pending = new Set<HTMLInputElement>();
let canvas: HTMLCanvasElement | undefined;

function flush(): void {
  const inputs = [...pending];
  pending.clear();
  const entries: Array<[HTMLInputElement, number]> = [];
  const dpr = window.devicePixelRatio || 1;
  for (const el of inputs) {
    if (!el.isConnected) continue;
    const s = getComputedStyle(el);
    const font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    let bias = cache.get(font);
    if (bias === undefined) {
      const ctx = (canvas ??= document.createElement("canvas")).getContext("2d");
      if (!ctx) return;
      ctx.font = font;
      const m = ctx.measureText("H");
      bias = (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent - m.actualBoundingBoxAscent) / 2;
      cache.set(font, bias);
    }
    entries.push([el, bias]);
  }
  for (const [el, bias] of entries) {
    const scaled = bias * dpr;
    el.style.setProperty("--ouro-input-pt", scaled < -0.5 ? `${-bias * 2}px` : "");
    el.style.setProperty("--ouro-input-pb", scaled > 0.5 ? `${bias * 2}px` : "");
  }
}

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
  if (pending.size === 0) queueMicrotask(flush);
  pending.add(el as HTMLInputElement);
}
