import { expect } from "@playwright/test";
import { inOneSentence } from "./phrases";
import { pressTab } from "../ouro/story";
import { heard, heardOrDescribed, onOlderMacOS, said, startReading, test } from "./screen-reader";
import { storyIds } from "./stories";

test.use({ storyId: storyIds.menuBar });

test("MenuBar opens File from the keyboard on its first item, reads the next item, and returns to File on Escape", async ({ page, sr }) => {
  await startReading(sr, page);
  const file = page.getByRole("menuitem", { name: "File", exact: true });
  // VoiceOver on macOS 26 speaks only the bar's hint ("You are currently on a menu bar…"), not File, when focus is moved there
  // by script, so on a Mac the spec comes into the bar by Tab from a control before it, as a person does (ourostack/ouro-ui#2708).
  // NVDA reads File as focus moves there by script; a Tab from that control landed on the bar's second menu under NVDA, so it
  // keeps the scripted move.
  if (process.platform === "darwin") {
    await page.getByRole("menubar").evaluate((bar) => {
      const before = document.createElement("button");
      before.textContent = "Before the bar";
      before.dataset["testHarness"] = "";
      bar.before(before);
    });
    await page.getByRole("button", { name: "Before the bar" }).focus();
    // Focus reaches File within 30 to 100 ms and VoiceOver now and then says nothing at all for it (ourostack/ouro-ui#3895).
    await heardOrDescribed(sr, () => pressTab(page), (phrase) => inOneSentence(phrase, /\bfile\b/i), (phrase) => inOneSentence(phrase, /\bfile\b/i), '"File", the bar\'s first menu, reached by Tab', { finding: "ourostack/ouro-ui#3895", silentOnly: true });
  } else {
    await heard(sr, () => file.focus(), (phrase) => inOneSentence(phrase, /\bfile\b/i), '"File", the bar\'s first menu');
  }
  await expect(file).toBeFocused();
  const menu = page.getByRole("menu");
  const open = async () => {
    await page.keyboard.press("Enter");
    await expect(menu.getByRole("menuitem", { name: /^New recipe/ })).toBeFocused();
  };
  // macOS 15's VoiceOver says only its hint as a menu opens on its first item, as Menu's spec records (ourostack/ouro-ui#1721).
  if (onOlderMacOS()) await said(sr, open, "as File opens on New recipe");
  else await heard(sr, open, (phrase) => inOneSentence(phrase, /\bnew recipe\b/i), '"New recipe", the first item, as File opens');
  await menu.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)));
  await heard(sr, () => page.keyboard.press("ArrowDown"), (phrase) => inOneSentence(phrase, /\bsave\b/i), '"Save", the next item');
  await heard(sr, () => page.keyboard.press("Escape"), (phrase) => inOneSentence(phrase, /\bfile\b/i), '"File" as focus returns');
  await expect(menu).toBeHidden();
  await expect(file).toBeFocused();
});

test("VoiceOver's cursor goes through an open MenuBar menu's items, and Escape returns to the bar", async ({ page, sr }) => {
  test.skip(process.platform !== "darwin", "NVDA has no cursor that moves apart from the focus in a menu");
  await startReading(sr, page);
  const file = page.getByRole("menuitem", { name: "File", exact: true });
  await said(sr, () => file.focus(), "as the focus moves to File");
  // VoiceOver drags the mouse along with its cursor; over the bar, it would open another menu.
  await page.getByRole("menubar").evaluate((bar) => (bar.style.pointerEvents = "none"));
  const menu = page.getByRole("menu");
  const first = menu.getByRole("menuitem", { name: /^New recipe/ });
  await said(sr, async () => {
    await page.keyboard.press("Enter");
    await expect(first).toBeFocused();
  }, "as File opens on New recipe");
  await menu.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)));
  // Not through said(): its capture and the move wait in one queue, so the move would never start.
  await sr.next({ capture: true });
  console.log(`[sr] as the cursor moves on to Save: "${await sr.lastSpokenPhrase()}"`);
  await expect(menu.getByRole("menuitem", { name: /^Save/ })).toBeFocused();
  await sr.previous({ capture: true });
  console.log(`[sr] as the cursor moves back to New recipe: "${await sr.lastSpokenPhrase()}"`);
  await expect(first).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(file).toBeFocused();
});

test("VoiceOver's cursor moving back past the top of an open MenuBar menu stays in the menu", async ({ page, sr }) => {
  test.skip(process.platform !== "darwin", "NVDA has no cursor that moves apart from the focus in a menu");
  await startReading(sr, page);
  const file = page.getByRole("menuitem", { name: "File", exact: true });
  await said(sr, () => file.focus(), "as the focus moves to File");
  // VoiceOver drags the mouse along with its cursor; over the bar, it would open another menu.
  await page.getByRole("menubar").evaluate((bar) => (bar.style.pointerEvents = "none"));
  const menu = page.getByRole("menu");
  await said(sr, async () => {
    await page.keyboard.press("Enter");
    await expect(menu.getByRole("menuitem", { name: /^New recipe/ })).toBeFocused();
  }, "as File opens on New recipe");
  await menu.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)));
  // Back past the first item is the menu itself, then round to its last item. Not through said(): its capture and the move
  // wait in one queue, so the move would never start.
  const save = menu.getByRole("menuitem", { name: /^Save/ });
  for (let step = 1; step <= 4 && !(await save.evaluate((item) => item === document.activeElement)); step++) {
    await sr.previous({ capture: true });
    console.log(`[sr] as the cursor moves back, step ${step}: "${await sr.lastSpokenPhrase()}"`);
    await expect(menu, `the menu stays open at step ${step}`).toBeVisible();
    await expect(file, `the cursor doesn't leave for File at step ${step}`).not.toBeFocused();
  }
  await expect(save).toBeFocused();
  expect(await sr.itemText(), "the item VoiceOver's cursor is on").toMatch(/Save/);
});

test("probe: where the cursor goes once Escape closes the menu", async ({ page, sr }) => {
  test.setTimeout(300_000);
  await startReading(sr, page);
  const file = page.getByRole("menuitem", { name: "File", exact: true });
  await said(sr, () => file.focus(), "as the focus moves to File");
  await page.getByRole("menubar").evaluate((bar) => (bar.style.pointerEvents = "none"));
  const log = async (label: string) => console.log(`[probe] ${label} | item "${await sr.itemText().catch(() => "failed")}" | said "${await sr.lastSpokenPhrase()}" | focus "${await page.evaluate(() => document.activeElement?.textContent?.slice(0, 20))}"`);
  await log("File focused, closed");
  await said(sr, () => page.keyboard.press("Enter"), "as File opens");
  await page.waitForTimeout(1500);
  await log("open");
  await sr.next({ capture: true });
  await log("next");
  await said(sr, () => page.keyboard.press("Escape"), "as Escape closes it");
  await page.waitForTimeout(1500);
  await log("escaped");
  for (let n = 0; n < 3; n++) { await sr.next({ capture: true }); await log(`after escape, next ${n + 1}`); }
});
