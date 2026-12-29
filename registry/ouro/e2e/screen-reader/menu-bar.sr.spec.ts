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

test("VoiceOver's cursor stays in the page when Escape closes a MenuBar menu", async ({ page, sr }) => {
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
  await sr.next({ capture: true });
  await expect(menu.getByRole("menuitem", { name: /^Save/ })).toBeFocused();
  await expect.poll(() => sr.itemText(), { message: "the cursor reaches Save before Escape" }).toMatch(/\bSave\b/);
  await said(sr, async () => {
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(file).toBeFocused();
  }, "after Escape closes File and the popup leaves the page");
  // Speech about File alone is not evidence of where the cursor rests (#7623).
  const cursor = await sr.itemText();
  console.log(`[sr] cursor after Escape: "${cursor}"`);
  if (!/\bFile\b/.test(cursor)) await sr.next({ capture: true });
  await expect.poll(() => sr.itemText(), { message: "the cursor is on File or moves to another control in the bar" }).toMatch(/\b(?:File|Edit|View)\b/);
});
