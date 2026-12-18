import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`conversation pane keeps chrome outside the reading area at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openStory(page, "chat-conversationpane--meeting-pane");
    const pane = page.locator('[data-ouro="conversation-pane"]');
    const header = pane.locator('[data-slot="conversation-pane-header"]');
    const messages = page.getByRole("region", { name: "Crew conversation" });
    const composer = pane.locator('[data-slot="conversation-pane-composer"]');
    const jump = page.getByRole("button", { name: "Jump to latest" });
    const disclosure = page.getByRole("button", { name: "Meeting in progress" });

    await expect(jump).toBeVisible();
    await expect(disclosure).toBeVisible();
    await expect(disclosure).toHaveAttribute("aria-expanded", viewport.width === 390 ? "false" : "true");
    if (viewport.width === 390) await disclosure.click();
    await expect(disclosure).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("button", { name: "Join meeting" })).toBeVisible();

    const boxes = await Promise.all([header.boundingBox(), messages.boundingBox(), jump.boundingBox(), composer.boundingBox()]);
    const [headBox, messageBox, jumpBox, composerBox] = boxes;
    expect(headBox).not.toBeNull();
    expect(messageBox).not.toBeNull();
    expect(jumpBox).not.toBeNull();
    expect(composerBox).not.toBeNull();
    expect(headBox!.y + headBox!.height).toBeLessThanOrEqual(messageBox!.y + 1);
    expect(messageBox!.y + messageBox!.height).toBeLessThanOrEqual(jumpBox!.y + 1);
    expect(jumpBox!.y + jumpBox!.height).toBeLessThanOrEqual(composerBox!.y + 1);
  });
}
