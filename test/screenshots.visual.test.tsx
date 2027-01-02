import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, server } from "vitest/browser";
import { cleanupStories, openOverlay, overlayOpeners, renderStory, setScheme, settle, stories } from "./stories.tsx";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

// Screenshot baselines (spec §8): light, dark and reduced motion, at 390px and
// 1280px. Runs only in the `visual` project (CI_VISUAL=1), in Chromium on
// Linux, and in WebKit for a subject whose parameters ask (`screenshot.webkit`), the renderers that produced
// the committed baselines: the
// `visual-baselines.yml` workflow regenerates them with `--update`. Dark is
// shadcn's `.dark` class on <html>. A subject with `forcedColors` adds a forced-colours shot, light, at
// each width.

// Each subject is a story whose parameters name it (`parameters: { screenshot: { name, open } }`, see
// test/stories.tsx), so a component adds its screenshots in its own story file.
const webkit = server.browser === "webkit";
const subjects = stories.flatMap(({ id, Story, parameters }) =>
  parameters.screenshot && (!webkit || parameters.screenshot.webkit)
    ? [
        {
          name: parameters.screenshot.name,
          id,
          Story,
          open: parameters.screenshot.open ?? false,
          focus: parameters.screenshot.focus ?? false,
          forcedColors: parameters.screenshot.forcedColors ?? false,
        },
      ]
    : [],
);

/** The committed Linux baselines' subject names, for this browser: `<name>-<mode>-<width>-<browser>-linux.png`. */
const baselineNames = new Set(
  Object.keys(import.meta.glob("./__screenshots__/screenshots.visual.test.tsx/*-linux.png"))
    .filter((path) => path.endsWith(`-${server.browser}-linux.png`))
    .map((path) => path.replace(/^.*\/(.+)-(light|dark|reduced-motion|forced-colors)-\d+-(chromium|webkit)-linux\.png$/, "$1")),
);

it("names each screenshot subject once, and every committed baseline has a subject", () => {
  expect(subjects.length).toBeGreaterThan(0);
  expect(new Set(subjects.map((subject) => subject.name)).size).toBe(subjects.length);
  // A story that loses its `screenshot` parameter would otherwise leave its baselines unchecked.
  const names = new Set(subjects.map((subject) => subject.name));
  expect([...baselineNames].filter((name) => !names.has(name))).toEqual([]);
});

const modes = [
  { name: "light", scheme: "light", reducedMotion: "no-preference" },
  { name: "dark", scheme: "dark", reducedMotion: "no-preference" },
  { name: "reduced-motion", scheme: "light", reducedMotion: "reduce" },
] as const;

const widths = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
];

let style: HTMLStyleElement;
beforeEach(() => {
  // A stable frame: no caret blink, no scrollbars, and the page fills the viewport.
  style = document.createElement("style");
  style.textContent = "html, body { margin: 0; min-height: 100vh; scrollbar-width: none; caret-color: transparent; }";
  document.head.append(style);
});
afterEach(async () => {
  await cleanupStories();
  style.remove();
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

/**
 * Waits until Chromium's composited layers have held still for three frames. A finished motion's element stays on its own layer
 * until the compositor lets it go, and text drawn on a layer loses subpixel antialiasing, so a shot taken before that frame and
 * one taken after differ. WebKit has no layer tree to read, and its few shots have nothing on a layer of their own to wait for.
 */
async function layersHeld(): Promise<void> {
  if (server.browser !== "chromium") return;
  let last = "";
  let same = 0;
  await vi.waitFor(
    async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const now = JSON.stringify((await commands.compositedLayers()).map((layer) => layer.element));
      same = now === last ? same + 1 : 0;
      last = now;
      if (same < 2) throw new Error("the composited layers are still changing");
    },
    { timeout: 10_000, interval: 0 },
  );
}

describe.each(widths)("at $width px", ({ width, height }) => {
  describe.each(modes)("$name", (mode) => {
    it.each(subjects)("$name", async ({ name, id, Story, open, focus }) => {
      await page.viewport(width, height);
      await commands.emulateMedia({ reducedMotion: mode.reducedMotion });
      setScheme(mode.scheme);
      const host = await renderStory(Story);
      await document.fonts.ready;
      await settle();
      if (open) {
        const [opener] = overlayOpeners(id, host);
        // A sheet in an app's own tree is open from the start, and covers what would open it.
        if (!document.querySelector("[role=dialog][data-open]")) await openOverlay(opener!);
        // Move focus off the opened overlay's first control, so the focus ring
        // (which follows the input type) never decides the image.
        (document.activeElement as HTMLElement | null)?.blur();
        await settle();
      }
      if (focus) {
        // Tab to the story's first control: a keyboard focus shows a Tooltip or HoverCard.
        await pressTab();
        await expect.poll(() => document.querySelector("[data-open]")).not.toBeNull();
        await settle();
      }
      await layersHeld();
      await expect(page).toMatchScreenshot(`${name}-${mode.name}-${width}`, {
        screenshotOptions: { animations: "disabled", caret: "hide" },
      });
    });
  });
});

// Forced colours are Chromium's: the choice of system colours is the same in every engine.
describe.each(widths)("at $width px, under forced colours", ({ width, height }) => {
  it.each(subjects.filter((subject) => subject.forcedColors && !webkit))("$name", async ({ name, Story }) => {
    await page.viewport(width, height);
    await commands.emulateMedia({ forcedColors: "active" });
    try {
      setScheme("light");
      await renderStory(Story);
      await document.fonts.ready;
      await settle();
      await expect(page).toMatchScreenshot(`${name}-forced-colors-${width}`, {
        screenshotOptions: { animations: "disabled", caret: "hide" },
      });
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });
});
