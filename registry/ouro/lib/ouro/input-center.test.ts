import { afterEach, describe, expect, it, vi } from "vitest";
import { centerInput } from "@/registry/ouro/lib/ouro/input-center";

const mounted: Element[] = [];
const tick = () => new Promise<void>((done) => queueMicrotask(done));

function makeInput(font: string): HTMLInputElement {
  const input = document.createElement("input");
  input.style.font = font;
  document.body.append(input);
  mounted.push(input);
  return input;
}

afterEach(() => {
  for (const el of mounted.splice(0)) el.remove();
  vi.restoreAllMocks();
});

describe("centerInput", () => {
  it("leaves the input alone when 2d canvas is unavailable", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValueOnce(null);
    const input = makeInput('400 14px "OuroCenterNoCanvas"');
    centerInput(input);
    await tick();
    expect(input.style.getPropertyValue("--ouro-input-pt")).toBe("");
    expect(input.style.getPropertyValue("--ouro-input-pb")).toBe("");
  });

  it("ignores null, non-input, and disconnected elements, and batches reads into one microtask", async () => {
    vi.spyOn(CanvasRenderingContext2D.prototype, "measureText").mockReturnValue({
      fontBoundingBoxAscent: 15,
      fontBoundingBoxDescent: 3,
      actualBoundingBoxAscent: 10,
    } as TextMetrics);
    const computed = vi.spyOn(window, "getComputedStyle");
    const queued = vi.spyOn(globalThis, "queueMicrotask");
    const div = document.createElement("div");
    div.style.font = '400 14px "OuroCenterNonInput"';
    document.body.append(div);
    mounted.push(div);
    const detached = document.createElement("input");
    detached.style.font = '400 14px "OuroCenterDetached"';
    const first = makeInput('400 14px "OuroCenterBatchA"');
    const second = makeInput('400 14px "OuroCenterBatchB"');

    centerInput(null);
    centerInput(div);
    centerInput(detached);
    centerInput(first);
    centerInput(second);
    // No synchronous layout read during commit, and one microtask covers every input queued in the same turn.
    expect(computed).not.toHaveBeenCalled();
    expect(queued).toHaveBeenCalledTimes(1);

    await tick();
    expect(div.style.getPropertyValue("--ouro-input-pb")).toBe("");
    expect(detached.style.getPropertyValue("--ouro-input-pb")).toBe("");
    expect(first.style.getPropertyValue("--ouro-input-pb")).toBe("2px");
    expect(second.style.getPropertyValue("--ouro-input-pb")).toBe("2px");
    expect(computed).toHaveBeenCalledTimes(2);

    // A later batch does not re-read inputs already flushed.
    computed.mockClear();
    const third = makeInput('400 14px "OuroCenterBatchC"');
    centerInput(third);
    await tick();
    expect(third.style.getPropertyValue("--ouro-input-pb")).toBe("2px");
    expect(computed).toHaveBeenCalledTimes(1);
  });

  it("sets --ouro-input-pb for low-sitting metrics, --ouro-input-pt for high-sitting metrics, leaves centred fonts alone, and caches per font", async () => {
    const dpr = window.devicePixelRatio || 1;
    const seenFonts: string[] = [];
    const fake = (ascent: number, descent: number, cap: number) =>
      ({ fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent, actualBoundingBoxAscent: cap }) as TextMetrics;
    const queue = [
      fake(15, 3, 10),
      fake(11, 3, 10),
      fake(10 + 3 + 1 / dpr, 3, 10),
      fake(10 + 3 - 1 / dpr, 3, 10),
      fake(15, 3, 10),
      fake(15, 3, 10),
      fake(15, 3, 10),
      fake(15, 3, 10),
    ];
    const measure = vi.spyOn(CanvasRenderingContext2D.prototype, "measureText").mockImplementation(function (this: CanvasRenderingContext2D, text: string) {
      expect(text).toBe("H");
      seenFonts.push(this.font);
      return queue.shift()!;
    });

    // Low-sitting font (e.g. macOS Chromium SF Pro / Windows Segoe UI): bias = +1px -> --ouro-input-pb: 2px.
    const low = makeInput('400 14px "OuroCenterLow"');
    centerInput(low);
    await tick();
    expect(low.style.getPropertyValue("--ouro-input-pb")).toBe("2px");
    expect(low.style.getPropertyValue("--ouro-input-pt")).toBe("");
    expect(seenFonts[0]).toContain("14px");
    expect(seenFonts[0]).toContain("OuroCenterLow");

    // Second call with the same computed font reads the cache without calling measureText again.
    const lowAgain = makeInput('400 14px "OuroCenterLow"');
    centerInput(lowAgain);
    await tick();
    expect(measure).toHaveBeenCalledTimes(1);
    expect(lowAgain.style.getPropertyValue("--ouro-input-pb")).toBe("2px");

    // High-sitting font: bias = -1px -> --ouro-input-pt: 2px, clearing any earlier --ouro-input-pb.
    low.style.font = '400 14px "OuroCenterHigh"';
    centerInput(low);
    await tick();
    expect(low.style.getPropertyValue("--ouro-input-pt")).toBe("2px");
    expect(low.style.getPropertyValue("--ouro-input-pb")).toBe("");

    // Boundary within <= 0.5 device px (e.g. Linux CI -0.50px at 1x, macOS WebKit "Ouro Text" +0.07px at 2x): untouched.
    low.style.font = '400 14px "OuroCenterEdgePos"';
    centerInput(low);
    await tick();
    expect(low.style.getPropertyValue("--ouro-input-pt")).toBe("");
    expect(low.style.getPropertyValue("--ouro-input-pb")).toBe("");

    low.style.font = '400 14px "OuroCenterEdgeNeg"';
    centerInput(low);
    await tick();
    expect(low.style.getPropertyValue("--ouro-input-pt")).toBe("");
    expect(low.style.getPropertyValue("--ouro-input-pb")).toBe("");

    // Style, weight and size each key the cache independently.
    centerInput(makeInput('italic 400 14px "OuroCenterLow"'));
    centerInput(makeInput('400 16px "OuroCenterLow"'));
    centerInput(makeInput('700 14px "OuroCenterLow"'));
    // Elements with font-variant-numeric (e.g. tabular-nums on NumberField) serialize getComputedStyle().font as "";
    // reading the four font longhands still measures and centres them.
    const tabular = makeInput('400 14px "OuroCenterTabular"');
    tabular.style.fontVariantNumeric = "tabular-nums";
    centerInput(tabular);
    await tick();
    expect(tabular.style.getPropertyValue("--ouro-input-pb")).toBe("2px");
    expect(seenFonts.at(-1)).toContain("OuroCenterTabular");
    expect(measure).toHaveBeenCalledTimes(8);
  });

  it("scales the 0.5 device-pixel threshold by devicePixelRatio and falls back to 1 when 0", async () => {
    const desc = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
    try {
      Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 2 });
      vi.spyOn(CanvasRenderingContext2D.prototype, "measureText").mockReturnValueOnce({
        fontBoundingBoxAscent: 13.75,
        fontBoundingBoxDescent: 3,
        actualBoundingBoxAscent: 10,
      } as TextMetrics);
      // bias = (13.75 - 3 - 10) / 2 = +0.375px: at 2x DPR, 0.375 * 2 = 0.75 > 0.5 -> --ouro-input-pb: 0.75px.
      const retina = makeInput('400 14px "OuroCenterRetina"');
      centerInput(retina);
      await tick();
      expect(retina.style.getPropertyValue("--ouro-input-pb")).toBe("0.75px");

      vi.spyOn(CanvasRenderingContext2D.prototype, "measureText").mockReturnValueOnce({
        fontBoundingBoxAscent: 12.25,
        fontBoundingBoxDescent: 3,
        actualBoundingBoxAscent: 10,
      } as TextMetrics);
      // bias = -0.375px: at 2x DPR, -0.375 * 2 = -0.75 < -0.5 -> --ouro-input-pt: 0.75px.
      const retinaNeg = makeInput('400 14px "OuroCenterRetinaNeg"');
      centerInput(retinaNeg);
      await tick();
      expect(retinaNeg.style.getPropertyValue("--ouro-input-pt")).toBe("0.75px");

      Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 0 });
      // Same cached +0.375px bias with fallback dpr 1: 0.375 <= 0.5 -> cleared.
      centerInput(retina);
      await tick();
      expect(retina.style.getPropertyValue("--ouro-input-pb")).toBe("");

      vi.spyOn(CanvasRenderingContext2D.prototype, "measureText").mockReturnValueOnce({
        fontBoundingBoxAscent: 14.5,
        fontBoundingBoxDescent: 3,
        actualBoundingBoxAscent: 10,
      } as TextMetrics);
      const zeroDpr = makeInput('400 14px "OuroCenterZeroDpr"');
      centerInput(zeroDpr);
      await tick();
      expect(zeroDpr.style.getPropertyValue("--ouro-input-pb")).toBe("1.5px");
    } finally {
      if (desc) Object.defineProperty(window, "devicePixelRatio", desc);
    }
  });
});
