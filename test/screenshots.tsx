import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, server } from "vitest/browser";
import { cleanupStories, openOverlay, overlayOpeners, renderStory, setScheme, settle, stories } from "./stories.tsx";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

// Each subject is a story whose parameters name it (`parameters: { screenshot: { name, open } }`, see
// test/stories.tsx), so a component adds its screenshots in its own story file.
const webkit = server.browser === "webkit";
export const subjects = stories.flatMap(({ id, Story, parameters }) =>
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

const modes = [
  { name: "light", scheme: "light", reducedMotion: "no-preference" },
  { name: "dark", scheme: "dark", reducedMotion: "no-preference" },
  { name: "reduced-motion", scheme: "light", reducedMotion: "reduce" },
] as const;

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

/** Every subject's shots at one width, in each mode, and under forced colours when it asks. */
export function screenshotsAt({ width, height }: { width: number; height: number }): void {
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

  describe(`at ${width} px`, () => {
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
  describe(`at ${width} px, under forced colours`, () => {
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
}
