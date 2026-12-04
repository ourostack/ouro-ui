import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("the agent pane switches threads without covering the conversation", async ({ page }) => {
  await openStory(page, "chat-agentpane--default");
  const pane = page.getByRole("complementary", { name: "Ouro assistant" });
  const first = page.getByRole("button", { name: /Plan the release/ });
  const second = page.getByRole("button", { name: /Review the tests/ });
  const messages = page.getByRole("region", { name: "Conversation with Ouro" });
  const composer = page.getByRole("textbox", { name: "Message Ouro" });

  await expect(first).toHaveAttribute("aria-current", "true");
  await expect(messages).toContainText("I will start with the change list");
  await expect(composer).toBeVisible();
  await second.click();
  await expect(second).toHaveAttribute("aria-current", "true");
  await expect(messages).toContainText("The component tests cover thread switching");
  await expect(composer).toBeVisible();
  await expect(pane.getByRole("separator", { name: "Resize Agent threads" })).toBeVisible();
});
