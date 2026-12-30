import { expect } from "@playwright/test";
import { inOneSentence } from "./phrases";
import { pressTab } from "../ouro/story";
import { heard, onOlderMacOS, said, startReading, test } from "./screen-reader";
import { storyIds } from "./stories";

test.use({ storyId: storyIds.menuBar });

test("MenuBar opens File from the keyboard on its first item, reads the next item, and returns to File on Escape", async ({ page, sr }) => {
  const file = page.getByRole("menuitem", { name: "File", exact: true });
  // VoiceOver on macOS 26 speaks only the bar's hint ("You are currently on a menu bar…"), not File, when focus is moved there
  // by script, so on a Mac the spec comes into the bar by Tab from a control before it, as a person does (ourostack/ouro-ui#2708).
  // NVDA reads File as focus moves there by script; a Tab from that control landed on the bar's second menu under NVDA, so it
  // keeps the scripted move.
  const mac = process.platform === "darwin";
  // The control is there before VoiceOver enters the page: added afterwards, VoiceOver often stayed on it through the first Tab
  // and said its hint, or nothing, instead of File (ourostack/ouro-ui#2148, ourostack/ouro-ui#3895).
  if (mac)
    await page.getByRole("menubar").evaluate((bar) => {
      const before = document.createElement("button");
      before.textContent = "Before the bar";
      before.dataset["testHarness"] = "";
      bar.before(before);
    });
  await startReading(sr, page);
  if (mac) {
    await page.getByRole("button", { name: "Before the bar" }).focus();
    await heard(sr, () => pressTab(page), (phrase) => inOneSentence(phrase, /\bfile\b/i), '"File", the bar\'s first menu, reached by Tab');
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
  // Back past the first item is the menu itself, then the first item again, then round to the last. Not through said():
  // its capture and the move wait in one queue, so the move would never start.
  const save = menu.getByRole("menuitem", { name: /^Save/ });
  let arrived = false;
  for (let step = 1; step <= 5 && !arrived; step++) {
    await sr.previous({ capture: true });
    console.log(`[sr] as the cursor moves back, step ${step}: "${await sr.lastSpokenPhrase()}"`);
    await expect(menu, `the menu stays open at step ${step}`).toBeVisible();
    // short poll: a move that ends on another item never focuses Save, and the next one follows it.
    arrived = await expect(save).toBeFocused({ timeout: 2_000 }).then(() => true, () => false);
    await expect(file, `the cursor doesn't leave for File at step ${step}`).not.toBeFocused();
  }
  await expect(save).toBeFocused();
  await expect.poll(() => sr.itemText(), { message: "the item VoiceOver's cursor is on" }).toMatch(/Save/);
});
