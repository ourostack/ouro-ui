import { afterAll, beforeAll, expect, it } from "vitest";
import { commands, page } from "vitest/browser";
import { forceSquircleFallback } from "../squircle-fallback.ts";
import { visitStoryOverlays } from "../story-axe.ts";
import { cleanupStories, renderStoryPage, setScheme, settle, stories } from "../stories.tsx";

let restore: () => void;
beforeAll(() => { restore = forceSquircleFallback(); });
afterAll(() => restore());

it("lists hosts whose unequal corners overlap", async () => {
  const seen = new Map<string, object>();
  let hosts = 0;
  const scan = (story: string, size: string, phase: string) => {
    for (const el of document.querySelectorAll<HTMLElement>("*")) {
      const style = getComputedStyle(el);
      if (!style.clipPath.startsWith("shape(")) continue;
      const w = el.offsetWidth, h = el.offsetHeight;
      if (!w || !h) continue;
      hosts++;
      const r = ["tl", "tr", "br", "bl"].map((k) => parseFloat(style.getPropertyValue("--sq-" + k)) * (style.getPropertyValue("--sq-" + k).includes("%") ? Math.min(w, h) / 100 : 1) || 0) as [number, number, number, number];
      const f = Math.min(1, w / (r[0] + r[1] || 1), w / (r[2] + r[3] || 1), h / (r[0] + r[3] || 1), h / (r[1] + r[2] || 1));
      const css = r.map((x) => x * f), ours = r.map((x) => Math.min(x, w / 2, h / 2));
      const off = Math.max(...css.map((x, i) => Math.abs(x - ours[i]!)));
      if (off < 0.5) continue;
      const key = story + "|" + size + "|" + el.className;
      if (!seen.has(key)) seen.set(key, { story, size, phase, element: el.tagName + "." + String(el.className).slice(0, 90), w, h, r, css, ours, off });
    }
  };
  const errors: string[] = [];
  for (const { id, Story } of stories) for (const [w, h, scheme] of [[390, 844, "light"], [1280, 800, "dark"]] as const) {
    try {
      await page.viewport(w, h); setScheme(scheme);
      const host = await renderStoryPage(Story as never);
      await settle();
      scan(id, w + "", "closed");
      await visitStoryOverlays(id, host, async (phase) => scan(id, w + "", phase));
    } catch (e) { errors.push(id + ": " + String(e).slice(0, 160)); }
    await cleanupStories();
  }
  await commands.writeFile("/__w/ouro-ui/ouro-ui/.tmp/overlap.json", JSON.stringify({ stories: stories.length, hosts, errors, found: [...seen.values()] }, null, 1));
  expect(hosts).toBeGreaterThan(0);
}, 2_400_000);
