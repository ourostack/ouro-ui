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

/** The darkest pixel well inside the notch, and the largest change outside it from the same avatar under a mask that cuts nothing.
 * Not from the avatar with no mask: an engine smooths a masked element's whole edge differently, which would hide what the cut does. */
function read(surface: HTMLElement, rtl: boolean, notched: Awaited<ReturnType<typeof darkness>>, uncut: Awaited<ReturnType<typeof darkness>>) {
  const style = getComputedStyle(surface);
  const center = parseFloat(style.getPropertyValue("--ouro-bite-c"));
  const radius = parseFloat(style.getPropertyValue("--ouro-bite-r"));
  const box = surface.offsetWidth;
  let inGap = 0;
  let outside = 0;
  notched.at.forEach((value, i) => {
    const x = ((i % notched.width) + 0.5) / notched.scale;
    const y = (Math.floor(i / notched.width) + 0.5) / notched.scale;
    const reach = (Math.abs((rtl ? x : box - x) - center) ** 4 + Math.abs(box - y - center) ** 4) ** 0.25;
    if (reach < radius - 1) inGap = Math.max(inGap, value);
    else if (reach > radius + 1) outside = Math.max(outside, Math.abs(value - uncut.at[i]!));
  });
  return { inGap, outside };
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
    surface.style.maskImage = "linear-gradient(#000, #000)";
    const uncut = await darkness(surface.getBoundingClientRect());
    found.push({ size: sizes[i], ...read(surface, dir === "rtl", notched, uncut) });
  }
  expect(found.filter(({ inGap }) => inGap > 8), "paint in the gap").toEqual([]);
  expect(found.filter(({ outside }) => outside > 8), "paint moved outside the gap").toEqual([]);
});

it("draws the whole presence dot over an avatar's corner without corner-shape", async () => {
  host = document.createElement("div");
  host.style.cssText = "position:fixed;left:0;top:0;padding:16px;display:grid;gap:16px;background:#fff";
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(sizes.map((size) => <Avatar key={size} name="Ana Lind" size={size} presence="available" presenceLabel="Available" />)));
  for (const surface of host.querySelectorAll<HTMLElement>("[data-ouro-bite]")) surface.style.visibility = "hidden";
  const dots = [...host.querySelectorAll<HTMLElement>("[data-ouro-avatar-presence]")];
  expect(dots).toHaveLength(sizes.length);
  const draw = async () => {
    const drawn = [];
    for (const dot of dots) drawn.push((await darkness(dot.getBoundingClientRect())).at);
    return drawn;
  };
  const native = await draw();
  restore = forceSquircleFallback();
  const fallback = await draw();
  const changed = sizes.map((size, i) => ({ size, most: Math.max(...fallback[i]!.map((value, at) => Math.abs(value - native[i]![at]!))) }));
  expect(changed.filter(({ most }) => most > 8), "part of the dot is missing").toEqual([]);
});
