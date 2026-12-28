import { expect, it } from "vitest";
import { commands, page } from "vitest/browser";
import { findSquirclePaint } from "@/registry/ouro/check/squircle-paint";
import { forceSquircleFallback } from "./squircle-fallback";
import { cleanupStories, renderStoryPage, setScheme, settle, story } from "./stories.tsx";

it("probe: the chip's start edge", async () => {
  (window as unknown as { __ouroPaintCapture: unknown }).__ouroPaintCapture = (clip: never) => commands.squircleCapture(clip);
  for (const [w, h, scheme] of [[1280, 800, "dark"], [1280, 800, "light"], [390, 844, "light"]] as const) {
    await page.viewport(w, h);
    setScheme(scheme);
    const host = await renderStoryPage(story("Combobox/SelectedDetails"));
    host.parentElement!.style.padding = "1rem";
    await settle();
    const all = () => [...document.querySelectorAll<HTMLElement>("[data-ouro-part=chip], [data-ouro-combobox-chip], [class*='bg-secondary']")];
    const dump = async (tag: string) => {
      for (const el of all().slice(0, 3)) {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        const x = Math.floor(r.x) - 3, y = Math.floor(r.y) - 2;
        const img = new Image();
        img.src = await commands.squircleCapture({ x, y, width: 12, height: Math.ceil(r.height) + 4 });
        await img.decode();
        const c = new OffscreenCanvas(img.width, img.height).getContext("2d")!;
        c.drawImage(img, 0, 0);
        const d = c.getImageData(0, 0, img.width, img.height).data;
        const rows = [];
        for (let yy = 0; yy < img.height; yy++) rows.push(Array.from({ length: img.width }, (_, xx) => d[(yy * img.width + xx) * 4]).join(" "));
        console.info("CHIP", tag, w, scheme, el.className.slice(0, 60), JSON.stringify({ x: r.x, y: r.y, w: r.width, h: r.height, bg: s.backgroundColor, radius: s.borderRadius, tl: s.getPropertyValue("--sq-tl"), clip: s.clipPath.slice(0, 50) }), "\n" + rows.join("\n"));
      }
    };
    await dump("native");
    const restore = forceSquircleFallback();
    await settle();
    await dump("fallback");
    console.info("CHIP found", w, scheme, JSON.stringify(await findSquirclePaint()));
    for (const el of all()) { const r = el.getBoundingClientRect(); el.style.translate = `${Math.ceil(r.x) - r.x}px ${Math.ceil(r.y) - r.y}px`; }
    await dump("aligned");
    console.info("CHIP found aligned", w, scheme, JSON.stringify(await findSquirclePaint()));
    restore();
    await cleanupStories();
  }
  expect(1).toBe(1);
}, 300_000);
