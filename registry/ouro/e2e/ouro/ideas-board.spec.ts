import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("an idea goes from the paper to the person's own list, and the page asks no other site for anything", async ({ page }) => {
  const elsewhere: string[] = [];
  await openStory(page, "feedback-ideasboard--first-time");
  const home = new URL(page.url()).origin;
  page.on("request", (request) => {
    if (!request.url().startsWith("data:") && !request.url().startsWith("blob:") && new URL(request.url()).origin !== home) elsewhere.push(request.url());
  });
  const board = page.getByRole("region", { name: "Got an idea?" });
  await board.getByRole("textbox").fill("a bigger font for the steps");
  await board.getByRole("button", { name: "Send", exact: true }).click();
  await expect(board.getByRole("heading", { name: "Yours" })).toBeVisible();
  await expect(board.getByText("a bigger font for the steps")).toBeVisible();
  await expect(board.getByRole("textbox")).toHaveValue("");
  expect(elsewhere).toEqual([]);
});

test("yes to a drawing goes back to the board, with the answer under the idea", async ({ page }) => {
  await openStory(page, "feedback-ideasboard--question");
  await page.getByRole("button", { name: "Yes, that!" }).click();
  await expect(page.getByRole("heading", { name: "Got an idea?" })).toBeFocused();
  await expect(page.getByText("Yes! We'll tell you when it's in the app.")).toBeVisible();
});
