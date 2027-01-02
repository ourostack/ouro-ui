import { expect, it } from "vitest";
import { server } from "vitest/browser";
import { screenshotsAt, subjects } from "./screenshots.tsx";

// Screenshot baselines (spec §8): light, dark and reduced motion, at 390px and
// 1280px. Runs only in the `visual` project (CI_VISUAL=1), in Chromium on
// Linux, and in WebKit for a subject whose parameters ask (`screenshot.webkit`), the renderers that produced
// the committed baselines: the
// `visual-baselines.yml` workflow regenerates them with `--update`. Dark is
// shadcn's `.dark` class on <html>. A subject with `forcedColors` adds a forced-colours shot, light, at
// each width. The shots at 1280px are in screenshots-1280.visual.test.tsx, so each width has a page of its own and the
// two run side by side; both files' baselines are in this one's folder (vitest.config.ts).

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

screenshotsAt({ width: 390, height: 844 });
