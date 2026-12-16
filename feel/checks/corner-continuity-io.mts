import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import sharp from "sharp";
import {
  measureCornerContinuity,
  type CornerContinuityFinding,
  type CornerContinuityOptions,
  type CornerContinuityResult,
  type CornerContinuityTarget,
  type Pixels,
} from "./corner-continuity.ts";

/** Decodes a PNG file path or Buffer into raw RGBA {@link Pixels} for {@link measureCornerContinuity}. */
export async function loadPngPixels(source: string | Buffer): Promise<Pixels> {
  const { data, info } = await sharp(source).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width: info.width, height: info.height };
}

/** Loads a PNG screenshot and runs {@link measureCornerContinuity} against `targets`. */
export async function measureCornerContinuityPng(
  source: string | Buffer,
  targets: readonly CornerContinuityTarget[],
  options?: CornerContinuityOptions,
): Promise<CornerContinuityResult> {
  const pixels = await loadPngPixels(source);
  return measureCornerContinuity(pixels, targets, options);
}

/**
 * Writes an enlarged diagnostic PNG crop around `target` with detected cutoff lines and corner arcs overlaid so a
 * reviewer can inspect real renderer output directly alongside numeric findings.
 */
export async function writeCornerContinuityProof(
  outPath: string,
  image: Pixels,
  target: CornerContinuityTarget,
  findings: readonly CornerContinuityFinding[],
  options: { padCssPx?: number | undefined; zoom?: number | undefined } = {},
): Promise<string> {
  const scale = target.scale ?? 1;
  const pad = Math.round((options.padCssPx ?? 24) * scale);
  const zoom = options.zoom ?? (scale >= 2 ? 2 : 3);
  const x0 = Math.max(0, Math.floor(target.box.x * scale - pad));
  const y0 = Math.max(0, Math.floor(target.box.y * scale - pad));
  const x1 = Math.min(image.width, Math.ceil((target.box.x + target.box.width) * scale + pad));
  const y1 = Math.min(image.height, Math.ceil((target.box.y + target.box.height) * scale + pad));
  const cropW = Math.max(1, x1 - x0);
  const cropH = Math.max(1, y1 - y0);

  const crop = Buffer.alloc(cropW * cropH * 4);
  for (let y = 0; y < cropH; y++) {
    const srcStart = ((y0 + y) * image.width + x0) * 4;
    crop.set(image.data.subarray(srcStart, srcStart + cropW * 4), y * cropW * 4);
  }

  // Paint crisp 1px diagnostic markers directly on the crop: red for horizontal/vertical cutoffs, amber for broken arcs.
  const put = (px: number, py: number, rgba: [number, number, number, number]) => {
    if (px < 0 || py < 0 || px >= cropW || py >= cropH) return;
    const o = (py * cropW + px) * 4;
    crop[o] = rgba[0];
    crop[o + 1] = rgba[1];
    crop[o + 2] = rgba[2];
    crop[o + 3] = rgba[3];
  };

  const radii =
    typeof target.radii === "number"
      ? { tl: target.radii, tr: target.radii, br: target.radii, bl: target.radii }
      : target.radii;

  for (const finding of findings) {
    if (finding.target !== target.id) continue;
    if (finding.measure === "cornerShadowCutoff" && finding.cutCoordPx !== undefined) {
      if (finding.axis === "vertical") {
        const cx = Math.round(finding.cutCoordPx - x0);
        for (let py = 0; py < cropH; py += 2) put(cx, py, [255, 32, 64, 255]);
      } else if (finding.axis === "horizontal") {
        const cy = Math.round(finding.cutCoordPx - y0);
        for (let px = 0; px < cropW; px += 2) put(px, cy, [255, 32, 64, 255]);
      }
    } else if (finding.measure === "cornerBorderGap") {
      const rDev = radii[finding.corner] * scale;
      const left = finding.corner === "tl" || finding.corner === "bl";
      const top = finding.corner === "tl" || finding.corner === "tr";
      const cx = (left ? target.box.x * scale + rDev : (target.box.x + target.box.width) * scale - rDev) - x0;
      const cy = (top ? target.box.y * scale + rDev : (target.box.y + target.box.height) * scale - rDev) - y0;
      const sx = left ? -1 : 1;
      const sy = top ? -1 : 1;
      const startDeg = finding.measurements["gapStartDeg"] ?? 10;
      const endDeg = finding.measurements["gapEndDeg"] ?? 80;
      for (let deg = startDeg; deg <= endDeg; deg += 2) {
        const theta = (deg * Math.PI) / 180;
        const px = Math.round(cx + sx * Math.cos(theta) * (rDev + scale));
        const py = Math.round(cy + sy * Math.sin(theta) * (rDev + scale));
        put(px, py, [245, 158, 11, 255]);
      }
    }
  }

  mkdirSync(dirname(outPath), { recursive: true });
  await sharp(crop, { raw: { width: cropW, height: cropH, channels: 4 } })
    .resize(cropW * zoom, cropH * zoom, { kernel: "nearest" })
    .png()
    .toFile(outPath);
  return outPath;
}
