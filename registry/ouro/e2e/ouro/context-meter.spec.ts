import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("a compose box's context meter is quiet at low use and opens its details on a press", async ({ page }) => {
  await openStory(page, "chat-contextmeter--in-composer");
  const meter = page.getByRole("meter", { name: "Context window" });
  await expect(meter).toHaveAttribute("aria-valuetext", "48K of 200K tokens (24%)");
  const button = page.getByRole("button", { name: "Context window" });
  await expect(button).toHaveText("");
  await button.click();
  const details = page.getByRole("dialog", { name: "Context window" });
  await expect(details.locator("p")).toHaveText("48K of 200K tokens (24%)");
  await expect(details.locator("dt")).toHaveText(["System", "Messages", "Tools", "Files"]);
});

test("a nearly full window shows its percentage", async ({ page }) => {
  await openStory(page, "chat-contextmeter--nearly-full");
  await expect(page.getByRole("button", { name: "Context window" })).toHaveText("96%");
});
