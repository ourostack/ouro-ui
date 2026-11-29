import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("messages queued while the agent is busy wait in order, and Edit, Send now and Remove each do what they say", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "chat-queuedock--in-a-conversation");
  const composer = page.getByRole("textbox", { name: "Message your agent" });
  await composer.fill("Thanks!");
  await composer.press("Enter");
  const dock = page.getByRole("region", { name: "3 messages queued" });
  await expect(dock.getByRole("listitem")).toHaveText([/vegetarian/, /under 40 minutes/, /Thanks!/]);
  // Edit takes the message back into the Composer, after the draft there, with focus on it.
  await composer.fill("One more thing:");
  await dock.getByRole("button", { name: "Edit “Make one of them vegetarian, please.”" }).click();
  await expect(composer).toHaveValue("One more thing:\nMake one of them vegetarian, please.");
  await expect(composer).toBeFocused();
  const two = page.getByRole("region", { name: "2 messages queued" });
  await two.getByRole("button", { name: "Send now “And keep everything under 40 minutes.”" }).click();
  await expect(page.getByText("Sent: And keep everything under 40 minutes.")).toBeVisible();
  const last = page.getByRole("button", { name: "Remove “Thanks!”" });
  await last.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: /queued/ })).toHaveCount(0);
  await expect(composer).toBeFocused();
});
