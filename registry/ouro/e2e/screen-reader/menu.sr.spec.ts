import { expect, type Page } from "@playwright/test";
import { inOneSentence, nameAndRole, withoutHints } from "./phrases";
import { heard, onOlderMacOS, said, startReading, test, type ScreenReader } from "./screen-reader";
import { storyIds } from "./stories";

test.use({ storyId: storyIds.menu });

test("Menu is announced from its trigger, reads each item the arrow keys reach, and returns to the trigger on Escape", async ({ page, sr }) => {
  await startReading(sr, page);
  const trigger = page.getByRole("button", { name: "Actions" });
  const saysTrigger = (phrase: string) => inOneSentence(phrase, nameAndRole("Actions", "button"));
  await heard(sr, () => trigger.focus(), saysTrigger, '"Actions", button');
  // Opened from the keyboard, the menu moves focus to its first item, Edit, which both readers must read. VoiceOver on
  // macOS 15 says only its hint ("You are currently in a menu.") and, asked, that the menu has keyboard focus; on
  // macOS 26.7.2, with the same WebKit 27.2, it reads "Edit menu item" (ourostack/ouro-ui#1721). So on macOS 15
  // (Darwin 24) that step is only logged, as a finding.
  const menu = page.getByRole("menu");
  const open = async () => {
    await page.keyboard.press("Enter");
    await expect(menu.getByRole("menuitem", { name: /^Edit/ })).toBeFocused();
  };
  if (onOlderMacOS()) {
    await said(sr, open, "as the menu opens on Edit");
    console.log("[sr] finding (ourostack/ouro-ui#1721): VoiceOver on macOS 15 does not read a menu's first item as the menu opens; macOS 26 does");
  } else {
    await heard(sr, open, (phrase) => inOneSentence(phrase, /\bedit\b/i), '"Edit", the first item, as the menu opens');
  }
  await menu.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)));
  await heard(sr, () => page.keyboard.press("ArrowDown"), (phrase) => inOneSentence(phrase, /\bduplicate\b/i), '"Duplicate", the next item');
  await expect(menu.getByRole("menuitem", { name: /^Duplicate/ })).toBeFocused();
  await heard(sr, () => page.keyboard.press("Escape"), saysTrigger, '"Actions", button, as focus returns');
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("Menu's submenu opens from the keyboard on its first item, and the left arrow returns to its trigger", async ({ page, sr }) => {
  await startReading(sr, page);
  const trigger = page.getByRole("button", { name: "Actions" });
  await heard(sr, () => trigger.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Actions", "button")), '"Actions", button');
  const menu = page.getByRole("menu").first();
  await said(sr, async () => {
    await page.keyboard.press("Enter");
    await expect(menu.getByRole("menuitem", { name: /^Edit/ })).toBeFocused();
  }, "as the menu opens on Edit");
  await menu.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)));
  const share = page.getByRole("menuitem", { name: "Share" });
  // Focus moves to Share directly, as the end-to-end spec moves it: a key press made as the menu settles can be dropped.
  await heard(sr, () => share.focus(), (phrase) => inOneSentence(phrase, /\bshare\b/i), '"Share", the submenu\'s trigger');
  await expect(share).toBeFocused();
  const copyLink = page.getByRole("menuitem", { name: "Copy link" });
  const openShare = async () => {
    await page.keyboard.press("ArrowRight");
    await expect(copyLink).toBeFocused();
  };
  if (onOlderMacOS()) await said(sr, openShare, "as Share opens on Copy link");
  else await heard(sr, openShare, (phrase) => inOneSentence(phrase, /\bcopy link\b/i), '"Copy link", the first item, as Share opens');
  await heard(sr, () => page.keyboard.press("ArrowLeft"), (phrase) => inOneSentence(phrase, /\bshare\b/i), '"Share" as focus returns');
  // Closed, and still closed under a pointer that rests where the submenu lay (ourostack/ouro-ui#2652).
  await expect(share).toHaveAttribute("aria-expanded", "false");
  await expect(share).toBeFocused();
});

test.describe("VoiceOver's cursor in an open menu", () => {
  test.skip(process.platform !== "darwin", "NVDA has no cursor that moves apart from the focus in a menu");

  /** Moves VoiceOver's cursor on once, and fails if all it met was a button with no name. */
  async function move(sr: ScreenReader, what: string): Promise<void> {
    // Not through said(): its capture and the move wait in one queue, so the move would never start.
    await sr.next({ capture: true });
    const phrase = await sr.lastSpokenPhrase();
    console.log(`[sr] ${what}: "${phrase}"`);
    expect(withoutHints(phrase), `${what}: a button with no name`).not.toMatch(/(?:^|\.\s+)(?:no action available )?button\.?(?:\s|$)/i);
  }

  /** Moves the cursor on until `name` has the focus, with a menu open at every step: VoiceOver can stop on the menu or a group on the way. */
  async function moveOnTo(page: Page, sr: ScreenReader, name: RegExp, limit: number): Promise<void> {
    const item = page.getByRole("menuitem", { name });
    for (let step = 1; step <= limit; step++) {
      await move(sr, `as the cursor moves on towards ${name.source}, step ${step}`);
      expect(await page.getByRole("menu").count(), `open menus on the way to ${name.source}`).toBeGreaterThan(0);
      if (await item.and(page.locator(":focus")).count()) return;
    }
    await expect(item).toBeFocused();
  }

  test("VoiceOver's cursor goes through Menu's items, and Escape returns to its trigger", async ({ page, sr }) => {
    await startReading(sr, page);
    const trigger = page.getByRole("button", { name: "Actions" });
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: /^Edit/ })).toBeFocused();
    // The cursor moves at once, without waiting for VoiceOver's speech, as a person can.
    await moveOnTo(page, sr, /^Duplicate/, 3);
    // On macOS 15 the cursor can start from the trigger and come in at the top, so it passes the menu, the group, Edit and Duplicate first.
    await moveOnTo(page, sr, /^Print/, 5);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("VoiceOver's cursor moved past a submenu's last item meets no button without a name, and stays in the open menus", async ({ page, sr }) => {
    await startReading(sr, page);
    const trigger = page.getByRole("button", { name: "Actions" });
    await trigger.focus();
    const menu = page.getByRole("menu").first();
    // Each step waits for VoiceOver's speech: its cursor trails the focus, and can take the focus back to Edit as it catches up.
    await said(sr, async () => {
      await page.keyboard.press("Enter");
      await expect(page.getByRole("menuitem", { name: /^Edit/ })).toBeFocused();
    }, "as the menu opens on Edit");
    await menu.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)));
    const share = page.getByRole("menuitem", { name: "Share" });
    await said(sr, () => share.focus(), "as the focus moves to Share");
    await expect(share).toBeFocused();
    await said(sr, () => page.keyboard.press("ArrowRight"), "as Share opens");
    await expect(page.getByRole("menuitem", { name: "Copy link" })).toBeFocused();
    // By the arrow key, as VoiceOver's cursor can still be outside a submenu that has just opened on macOS 15 (ourostack/ouro-ui#7825).
    await heard(sr, () => page.keyboard.press("ArrowDown"), (phrase) => inOneSentence(phrase, /\bemail\b/i), '"Email", the last item');
    await expect(page.getByRole("menuitem", { name: "Email" })).toBeFocused();
    // From here VoiceOver goes round to Copy link again, on to Delete in the parent menu, or in at the parent menu's top: it varies by run.
    for (let step = 1; step <= 4; step++) {
      await move(sr, `as the cursor moves on past Email, step ${step}`);
      expect(await page.evaluate(() => document.activeElement?.closest("[role=menu]") !== null), `the focus is in an open menu, step ${step}`).toBe(true);
    }
  });
});
