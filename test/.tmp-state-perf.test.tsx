import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { markStateTargets } from "@/registry/ouro/check/state-check";
import { checkStory, stopStoryCheck } from "./check-story";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { parkPointer, storyScanTimeout } from "./story-axe";
import { cleanupStories, renderStoryPage, setScheme, settle, stories } from "./stories";

afterEach(async () => {
  await stopStoryCheck();
  await cleanupStories();
  await parkPointer();
});

it("inventories the initial message targets", async () => {
  await page.viewport(390, 844);
  const entry = stories.find(({ id }) => id === "MessageList/Actions")!;
  await renderStoryPage(entry.Story);
  await settle();
  const targets = markStateTargets();
  expect({
    count: targets.length,
    focus: targets.filter((target) => target.focus).length,
    examples: targets.slice(0, 30).map(({ element }) => element),
  }).toEqual({});
});

it("measures the time cursor over an event", async () => {
  await page.viewport(390, 844);
  setScheme("dark");
  const entry = stories.find(({ id }) => id === "TimeGrid/Day")!;
  await renderStoryPage(entry.Story);
  await settle();
  const grid = document.querySelector<HTMLElement>('[data-slot="time-grid-slots"]')!;
  await act(async () => grid.focus());
  await settle();
  const cursor = document.querySelector<HTMLElement>('[data-ouro-time-grid-cursor] [data-slot="time-grid-slot-text"]')!;
  const event = document.querySelector<HTMLElement>('[data-ouro-event-key][aria-label^="Architecture forum"]')!;
  const time = event.querySelector<HTMLElement>('[data-slot="time-grid-event-time"]')!;
  const box = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  };
  const cursorBox = box(cursor);
  const eventBox = box(event);
  const timeBox = box(time);
  const withCursor = await page.screenshot({ save: false, animations: "disabled" });
  cursor.style.visibility = "hidden";
  const withoutCursor = await page.screenshot({ save: false, animations: "disabled" });
  cursor.style.visibility = "";
  const pixels = async (data: string) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(image, 0, 0);
    return { width: canvas.width, data: context.getImageData(0, 0, canvas.width, canvas.height).data };
  };
  const before = await pixels(withCursor);
  const after = await pixels(withoutCursor);
  const scale = before.width / innerWidth;
  const bounds = {
    left: Math.max(cursorBox.left, eventBox.left),
    right: Math.min(cursorBox.right, eventBox.right),
    top: Math.max(cursorBox.top, eventBox.top),
    bottom: Math.min(cursorBox.bottom, eventBox.bottom),
  };
  let different = 0;
  for (let y = Math.max(0, Math.ceil(bounds.top * scale)); y < Math.min(innerHeight * scale, bounds.bottom * scale); y++) {
    for (let x = Math.max(0, Math.ceil(bounds.left * scale)); x < Math.min(before.width, bounds.right * scale); x++) {
      const offset = (y * before.width + x) * 4;
      if (before.data.slice(offset, offset + 3).some((value, i) => value !== after.data[offset + i])) different++;
    }
  }
  expect({ cursorBox, eventBox, timeBox, bounds, different, cursor: cursor.textContent }).toEqual({});
}, storyScanTimeout);

it("photographs the occupied time cursor", async () => {
  const entry = stories.find(({ id }) => id === "TimeGrid/Day")!;
  for (const [width, height] of [[390, 844], [1280, 800]] as const) {
    for (const scheme of ["light", "dark"] as const) {
      await page.viewport(width, height);
      setScheme(scheme);
      const host = await renderStoryPage(entry.Story);
      host.parentElement!.style.padding = "1rem";
      await settle();
      const grid = document.querySelector<HTMLElement>('[data-slot="time-grid-slots"]')!;
      await act(async () => grid.focus());
      await settle();
      expect(document.querySelector("[data-ouro-time-grid-cursor-day]")).not.toBeNull();
      await page.screenshot({ path: `.tmp-proof/time-grid-${width}-${scheme}.png`, animations: "disabled" });
      await cleanupStories();
    }
  }
}, storyScanTimeout);

for (let index = 0; index < 81; index++) {
  it(`MessageList/Actions passes Ouro check in hover and focus (part ${index + 1}/81)`, async () => {
    await page.viewport(390, 844);
    const entry = stories.find(({ id }) => id === "MessageList/Actions")!;
    const findings = await checkStory(entry.Story, "padded", undefined, "states", { index, count: 81 });
    expect(findings).toEqual([]);
  }, storyScanTimeout);
}
