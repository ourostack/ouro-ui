import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

type Case = {
  id: string;
  story: string;
  trigger: string | RegExp;
  keys?: string[];
  phone?: boolean;
  aim: (page: Page, popup: Locator) => Promise<void>;
};

const button = (name: string | RegExp) => async (_page: Page, popup: Locator) => {
  const target = popup.getByRole("button", { name }).first();
  await target.focus();
  await expect(target).toBeFocused();
};
const closer = button(/^(Cancel|Done|Close|Not now|Got it|Save changes)/);

const cases: Case[] = [
  { id: "DatePicker day", story: "forms-datepicker--playground", trigger: "Choose date", aim: async (page) => {
    await expect(page.getByRole("button", { name: "Thursday, March 12, 2026" })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("button", { name: "Friday, March 13, 2026" })).toBeFocused();
  } },
  { id: "DatePicker close", story: "forms-datepicker--playground", trigger: "Choose date", aim: closer },
  { id: "Combobox sheet item", story: "forms-combobox--modes", trigger: "Herb", keys: ["Enter"], phone: true, aim: async (page, popup) => {
    await popup.getByRole("combobox").first().fill("Rosemary");
    await expect(popup.getByRole("option")).toHaveCount(1);
    await page.keyboard.press("ArrowDown");
  } },
  { id: "Combobox sheet done", story: "forms-combobox--phone-tags", trigger: /^Tags/, phone: true, aim: button("Done") },
  { id: "EmojiPicker grid", story: "chat-emojipicker--reactions", trigger: "Add a reaction", aim: async (page, popup) => {
    await popup.getByRole("searchbox").fill("rocket");
    await expect(popup.getByRole("grid", { name: "1 emoji" })).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await expect(popup.getByRole("button", { name: "rocket" })).toBeFocused();
  } },
  { id: "EmojiPicker search", story: "chat-emojipicker--reactions", trigger: "Add a reaction", keys: ["Enter"], aim: async (_page, popup) => {
    await popup.getByRole("searchbox").fill("rocket");
    await expect(popup.getByRole("grid", { name: "1 emoji" })).toBeVisible();
  } },
  { id: "EmojiPicker own button", story: "chat-emojipicker--insert-into-text", trigger: "Insert emoji", aim: button("party popper") },
  { id: "ReactionBar", story: "chat-reactionbar--with-picker", trigger: "Add reaction", aim: button("Party") },
  { id: "Command item", story: "menus-command--playground", trigger: "Search…", keys: ["Enter"], aim: async (_page, popup) => {
    await popup.getByRole("combobox").fill("bak");
    await expect(popup.getByRole("option")).toHaveCount(1);
  } },
  { id: "Dialog footer", story: "overlays-dialog--with-footer", trigger: /./, aim: closer },
  { id: "Dialog close", story: "overlays-dialog--playground", trigger: /./, aim: button(/^Close/) },
  { id: "Dialog controlled", story: "overlays-dialog--controlled", trigger: /./, aim: closer },
  { id: "Popover close", story: "overlays-popover--playground", trigger: "Share", aim: closer },
  { id: "Popover controlled", story: "overlays-popover--controlled", trigger: "Servings", aim: closer },
  { id: "Sheet close", story: "overlays-sheet--playground", trigger: "Save", aim: closer },
  { id: "ConfirmDialog cancel", story: "overlays-confirmdialog--destructive", trigger: "Delete recipe", aim: button("Cancel") },
  { id: "EditSheet cancel", story: "overlays-editsheet--playground", trigger: "Edit", aim: button(/^(Cancel|Close)/) },
  { id: "ThemePicker close", story: "actions-themepicker--in-popover", trigger: /Theme:/, aim: closer },
  { id: "Lightbox close", story: "display-lightbox--photos", trigger: /./, aim: button("Close") },
];

for (const item of cases) {
  for (const key of item.keys ?? ["Enter", " "]) {
    const keyName = key === " " ? "Space" : key;
    test.describe(`${item.id} ${keyName}`, () => {
      test.use(item.phone ? { viewport: { width: 390, height: 844 }, hasTouch: true } : { viewport: { width: 1280, height: 800 } });
      test("probe", async ({ page, browserName }) => {
        const out: Record<string, unknown> = {};
        const popups = page.locator('[role="dialog"], [role="alertdialog"]');
        try {
          await openStory(page, item.story);
          const trigger = page.locator("#storybook-root").getByRole("button", { name: item.trigger, includeHidden: true }).first();
          out["trigger"] = (await trigger.textContent())?.slice(0, 24);
          await trigger.focus();
          await page.keyboard.press(key);
          await expect(popups).toHaveCount(1);
          await expect(popups).toBeVisible();
          await item.aim(page, popups);
          await page.evaluate(() => {
            const count = () => document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length;
            const w = window as unknown as { opened: number };
            w.opened = 0;
            let last = count();
            new MutationObserver(() => {
              const now = count();
              if (now > last) w.opened += now - last;
              last = now;
            }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["role"] });
          });
          await page.keyboard.down(key);
          out["focusBackWhileDown"] = await expect(trigger).toBeFocused({ timeout: 3000 }).then(() => true, () => false); // short poll: probe only
          const expandedSeen: (string | null)[] = [];
          for (let i = 0; i < 4; i++) {
            await page.keyboard.down(key);
            await page.waitForTimeout(80);
            expandedSeen.push(await trigger.getAttribute("aria-expanded"));
          }
          out["whileHeld"] = expandedSeen.join(",");
          await page.keyboard.up(key);
          await page.waitForTimeout(1200);
          out["openAfterRelease"] = await popups.count();
          out["reopens"] = await page.evaluate(() => (window as unknown as { opened: number }).opened);
          if ((await popups.count()) === 0) {
            await expect(trigger).toBeFocused();
            await page.keyboard.press(key);
            out["freshPressOpens"] = await expect(popups).toHaveCount(1, { timeout: 4000 }).then(() => true, () => false); // short poll: probe only
          }
        } catch (error) {
          out["error"] = String(error).replace(/\u001b\[[0-9;]*m/g, "").replace(/\s+/g, " ").slice(0, 260);
        }
        const bad = Number(out["reopens"] ?? 0) > 0 || Number(out["openAfterRelease"] ?? 0) > 0;
        console.log(`ROW ${browserName} | ${item.id} | ${keyName} | ${out["error"] ? "ERROR" : bad ? "REOPENS" : "ok"} | ${JSON.stringify(out)}`);
      });
    });
  }
}
