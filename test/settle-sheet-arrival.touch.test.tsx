import { afterEach, expect, it } from "vitest";
import { loadSheet } from "@/registry/ouro/components/ouro/sheet/sheet-loader";
import { cleanupStories, overlayOpeners, renderStory, settle, story } from "./stories.tsx";

// Runs in the `touch` project: Chromium as a 390x844 phone with a coarse pointer. In a file of its own, so the sheet's code
// is not here until this test lets it arrive (sheet-loader.ts keeps it for the page). On a busy runner the first Combobox a
// shard draws waits on that code, and the field it draws first is replaced when the code comes (#5541).

afterEach(async () => {
  await cleanupStories();
});

it("settles a phone's Combobox only once the sheet's code is here, so the opener the scan finds is still on the page to press", async () => {
  // The code comes half a second after the field first draws, after the page's animations have ended.
  const held = loadSheet(() => new Promise((resolve) => setTimeout(() => resolve(import("@/registry/ouro/components/ouro/sheet/sheet-lazy")), 500)));
  const host = await renderStory(story("Combobox/Playground"));
  await settle();

  // The field is in the sheet's form already, so the code's arrival replaces nothing.
  expect(host.querySelector("[data-ouro-combobox-trigger]")).not.toBeNull();
  const [opener] = overlayOpeners("Combobox/Playground", host);
  await held;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(opener?.trigger?.isConnected).toBe(true);
});
