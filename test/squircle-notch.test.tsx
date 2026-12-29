import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { Avatar } from "@/registry/ouro/components/ouro/avatar/avatar";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { forceSquircleFallback } from "./squircle-fallback";

// The gap round an avatar's presence dot shows what's behind the avatar. Where corner-shape is missing, the clip path once painted a
// hairline across it, along the avatar's squircle (#7526). A black avatar on white with its dot hidden leaves only that line in the gap.

const black = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96"/></svg>')}`;
const sizes = ["xs", "sm", "md", "lg", "xl", "2xl", "3xl"] as const;
let root: Root | undefined;
let host: HTMLElement | undefined;
let restore: (() => void) | undefined;

afterEach(async () => {
  restore?.();
  restore = undefined;
  await act(async () => root?.unmount());
  host?.remove();
});

/** The pixels of a rectangle, as darkness from 0 (white) to 255 (black). */
async function darkness(rect: DOMRect): Promise<{ width: number; scale: number; at: number[] }> {
  const picture = new Image();
  picture.src = await commands.squircleCapture({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
  await picture.decode();
  const canvas = new OffscreenCanvas(picture.width, picture.height);
  const context = canvas.getContext("2d")!;
  context.drawImage(picture, 0, 0);
  const { data } = context.getImageData(0, 0, picture.width, picture.height);
  return { width: picture.width, scale: picture.width / rect.width, at: Array.from({ length: data.length / 4 }, (_, i) => 255 - data[i * 4 + 1]!) };
}

/** The darkest pixel well inside the notch, and the largest change outside it from the same avatar without the mask that clears the notch. */
function read(surface: HTMLElement, rtl: boolean, notched: Awaited<ReturnType<typeof darkness>>, unmasked: Awaited<ReturnType<typeof darkness>>) {
  const style = getComputedStyle(surface);
  const center = parseFloat(style.getPropertyValue("--ouro-bite-c"));
  const radius = parseFloat(style.getPropertyValue("--ouro-bite-r"));
  const box = surface.offsetWidth;
  let inGap = 0;
  let outside = 0;
  const moved: string[] = [];
  const line = 0.711 * (center + radius);
  const exact = (px: number, py: number) => {
    let hit = 0;
    for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) {
      const x = (px + (a + 0.5) / 16) / notched.scale;
      const y = (py + (b + 0.5) / 16) / notched.scale;
      const half = box / 2;
      const inside = Math.abs(x - half) ** 4 + Math.abs(y - half) ** 4 < half ** 4;
      const cut = Math.abs((rtl ? x : box - x) - center) ** 4 + Math.abs(box - y - center) ** 4 < radius ** 4;
      if (inside && !cut) hit++;
    }
    return Math.round((hit / 256) * 255);
  };
  notched.at.forEach((value, i) => {
    const x = ((i % notched.width) + 0.5) / notched.scale;
    const y = (Math.floor(i / notched.width) + 0.5) / notched.scale;
    const reach = (Math.abs((rtl ? x : box - x) - center) ** 4 + Math.abs(box - y - center) ** 4) ** 0.25;
    if (reach < radius - 1) inGap = Math.max(inGap, value);
    else if (reach > radius + 1) {
      outside = Math.max(outside, Math.abs(value - unmasked.at[i]!));
      if (Math.abs(value - unmasked.at[i]!) > 8) moved.push(`at ${x},${y} beyond notch ${(reach - radius).toFixed(2)} inside line ${(((rtl ? x : box - x) + box - y) / Math.SQRT2 - line).toFixed(2)} masked ${value} unmasked ${unmasked.at[i]} exact ${exact(i % notched.width, Math.floor(i / notched.width))}`);
    }
  });
  return { inGap, outside, moved };
}

it.each([
  ["initials", "ltr"],
  ["initials", "rtl"],
  ["a picture", "ltr"],
  ["a picture", "rtl"],
] as const)("leaves the gap round the presence dot of an avatar with %s clear without corner-shape, %s", async (content, dir) => {
  host = document.createElement("div");
  host.dir = dir;
  host.style.cssText = "position:fixed;left:0;top:0;padding:16px;display:grid;gap:16px;background:#fff";
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(sizes.map((size) => <Avatar key={size} name="Ana Lind" src={content === "a picture" ? black : undefined} size={size} presence="available" presenceLabel="Available" />)));
  for (const dot of host.querySelectorAll<HTMLElement>("[data-ouro-avatar-presence]")) dot.style.visibility = "hidden";
  if (content === "a picture") await expect.poll(() => [...host!.querySelectorAll("img")].filter((img) => img.naturalWidth > 0).length).toBe(sizes.length);
  const surfaces = [...host.querySelectorAll<HTMLElement>("[data-ouro-bite]")];
  expect(surfaces).toHaveLength(sizes.length);
  for (const surface of surfaces) {
    surface.style.background = "#000";
    surface.style.color = "#000";
  }
  restore = forceSquircleFallback();
  const found = [];
  for (const [i, surface] of surfaces.entries()) {
    const notched = await darkness(surface.getBoundingClientRect());
    surface.style.maskImage = "none";
    const unmasked = await darkness(surface.getBoundingClientRect());
    found.push({ size: sizes[i], ...read(surface, dir === "rtl", notched, unmasked) });
  }
  expect(found.filter(({ inGap }) => inGap > 8), "paint in the gap").toEqual([]);
  expect(found.filter(({ outside }) => outside > 8), "paint moved outside the gap").toEqual([]);
});
