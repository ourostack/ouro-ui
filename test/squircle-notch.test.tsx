import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { Avatar } from "@/registry/ouro/components/ouro/avatar/avatar";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { forceSquircleFallback } from "./squircle-fallback";

// The gap round an avatar's presence dot shows what's behind the avatar. Where corner-shape is missing, the clip path once painted a
// hairline across it, along the avatar's squircle (#7526). A black avatar on white with its dot hidden leaves only that line in the gap.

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

/** The darkest pixel well inside the notch, and the largest change outside it between two captures of the same avatar. */
function read(surface: HTMLElement, rtl: boolean, fallback: Awaited<ReturnType<typeof darkness>>, drawn: Awaited<ReturnType<typeof darkness>>) {
  const style = getComputedStyle(surface);
  const center = parseFloat(style.getPropertyValue("--ouro-bite-c"));
  const radius = parseFloat(style.getPropertyValue("--ouro-bite-r"));
  const box = surface.offsetWidth;
  let inGap = 0;
  let onEdge = 0;
  fallback.at.forEach((value, i) => {
    const x = ((i % fallback.width) + 0.5) / fallback.scale;
    const y = (Math.floor(i / fallback.width) + 0.5) / fallback.scale;
    const reach = (Math.abs((rtl ? x : box - x) - center) ** 4 + Math.abs(box - y - center) ** 4) ** 0.25;
    if (reach < radius - 1) inGap = Math.max(inGap, value);
    else if (reach > radius + 1) onEdge = Math.max(onEdge, Math.abs(value - drawn.at[i]!));
  });
  return { inGap, onEdge };
}

it.each([
  ["circle", "ltr"],
  ["circle", "rtl"],
  ["square", "ltr"],
] as const)("leaves the gap round the presence dot of a %s avatar clear without corner-shape, %s", async (shape, dir) => {
  host = document.createElement("div");
  host.dir = dir;
  host.style.cssText = "position:fixed;left:0;top:0;padding:16px;display:grid;gap:16px;background:#fff";
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(sizes.map((size) => <Avatar key={size} name="Ana Lind" shape={shape} size={size} presence="available" presenceLabel="Available" />)));
  for (const dot of host.querySelectorAll<HTMLElement>("[data-ouro-avatar-presence]")) dot.style.visibility = "hidden";
  const surfaces = [...host.querySelectorAll<HTMLElement>("[data-ouro-bite]")];
  expect(surfaces).toHaveLength(sizes.length);
  for (const surface of surfaces) {
    surface.style.background = "#000";
    surface.style.color = "#000";
  }
  const drawn = [];
  for (const surface of surfaces) drawn.push(await darkness(surface.getBoundingClientRect()));
  restore = forceSquircleFallback();
  const found = [];
  for (const [i, surface] of surfaces.entries()) found.push({ size: sizes[i], ...read(surface, dir === "rtl", await darkness(surface.getBoundingClientRect()), drawn[i]!) });
  console.info("PROBE", shape, dir, "fix", JSON.stringify(found));
  for (const k of [0.55, 0.65, 0.75]) {
    const style = document.createElement("style");
    style.textContent = `@layer squircle-corners { [data-ouro-bite][data-ouro-bite] { border-end-end-radius: calc(${k} * min(var(--sq-br), 50%)) !important; } }`;
    document.head.append(style);
    const out = [];
    for (const [i, surface] of surfaces.entries()) out.push({ size: sizes[i], r: getComputedStyle(surface).borderEndEndRadius, ...read(surface, dir === "rtl", await darkness(surface.getBoundingClientRect()), drawn[i]!) });
    console.info("PROBE", shape, dir, k, JSON.stringify(out));
    style.remove();
  }
  expect(found.filter(({ inGap }) => inGap > 24), "paint in the gap").toEqual([]);
  expect(found.filter(({ onEdge }) => onEdge > 40), "the avatar's edge moved").toEqual([]);
});
