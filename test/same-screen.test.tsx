import axe from "axe-core";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { animationsSettled } from "@/registry/ouro/census/census-collect.mjs";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import journey from "./fixtures/same-screen/list.journey.json";
import { readingProblems, sameScreenProblems, type Journey, type ScreenReading } from "./fixtures/same-screen/ouro-same-screen.mts";
import { ListScreen } from "./same-screen/list-screen";
import { readScreen, type ScreenAxe } from "./same-screen/read-screen";

// Core's same-screen rule (standard/hx/same-screen.md): web runs the list journey and reads the screen after every step, and
// its reading is the reference each native kit compares with. Core records it as standard/hx/journeys/list.web.json; this
// keeps web's live reading equal to the copy in test/fixtures/same-screen/list.web.json, so a change to web's screen can't
// move the reference without a new recording. Each run writes the live reading to .tmp/same-screen/list.web.json.
const geist = new URL("../site/public/fonts/geist-5.3.0.woff2", import.meta.url).href;

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  await page.viewport(1280, 800);
});

async function settle() {
  await expect.poll(() => animationsSettled()).toBe(true);
  await act(async () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function press(key: string) {
  if (key === "Tab" || key === "Shift+Tab") await pressTab({ shift: key === "Shift+Tab" });
  else await userEvent.keyboard(`{${key}}`);
}

it("reads core's list journey as its recorded web reading, step by step", async () => {
  const font = new FontFace("Geist", `url(${geist})`);
  document.fonts.add(await font.load());
  const { width, height } = (journey as Journey).screen;
  await page.viewport(width, height);
  host = document.createElement("div");
  host.style.cssText = `position:fixed;left:0;top:0;width:${width}px;height:${height}px;overflow:hidden;font-family:Geist;--font-sans:Geist;--font-heading:Geist`;
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<ListScreen />));

  const steps: Record<string, ReturnType<typeof readScreen>> = {};
  for (const step of (journey as Journey).steps) {
    if (step.key) await press(step.key);
    await settle();
    steps[step.id] = readScreen(host, axe as unknown as ScreenAxe);
  }
  const reading: ScreenReading = { journey: journey.name, version: journey.version, platform: "web", screen: { width, height }, steps };
  await commands.writeFile(".tmp/same-screen/list.web.json", `${JSON.stringify(reading, null, 2)}\n`);

  expect(readingProblems(journey as Journey, reading)).toEqual([]);
  const recorded = JSON.parse(await commands.readFile("test/fixtures/same-screen/list.web.json")) as ScreenReading;
  expect(sameScreenProblems(recorded, reading)).toEqual([]);
});
