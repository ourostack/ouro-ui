import { expect, test, type Page } from "@playwright/test";

// The grocery list on OuroApp's page: a real app, its shared code in a Worker, in real tabs of the built site.

const PAGE = "docs/ouro-app/";
const list = (page: Page) => page.getByRole("list", { name: "To buy" });
const field = (page: Page) => page.getByRole("textbox", { name: "Something to buy" });
async function open(page: Page) {
  await page.goto(PAGE);
  await expect(list(page)).toBeVisible();
}
async function add(page: Page, name: string) {
  await field(page).fill(name);
  await field(page).press("Enter");
}

test("the list adds, asks before it deletes, and opens again as it was", async ({ page }) => {
  await open(page);
  await add(page, "Capers");
  await expect(list(page).getByText("Capers", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Delete Orzo" }).click();
  const question = page.getByRole("alertdialog", { name: "Delete Orzo?" });
  await question.getByRole("button", { name: "Delete" }).click();
  await expect(question).toBeHidden();
  await expect(list(page).getByText("Orzo", { exact: true })).toBeHidden();
  await page.reload();
  await expect(list(page).getByRole("listitem")).toHaveText([/Lemons/, /Parsley/, /Capers/]);
});

test("a tab that is closed in the middle of a save leaves the old list or the new one, whole", async ({ context }) => {
  test.slow();
  let known = ["Lemons", "Orzo", "Parsley"];
  for (let turn = 0; turn < 12; turn += 1) {
    const page = await context.newPage();
    await open(page);
    const names = await list(page).getByRole("listitem").evaluateAll((rows) => rows.map((row) => row.querySelector("button")!.getAttribute("aria-label")!.replace("Delete ", "")));
    // The one that was being added when the last tab closed is there or it isn't, and nothing else has changed.
    expect([known.join(), known.slice(0, -1).join()]).toContain(names.join());
    known = [...names, `Thing ${turn}`];
    await field(page).fill(`Thing ${turn}`);
    // Pressed in the page and closed right away: the first turns close it before its save lands, the later ones after.
    await page.getByRole("button", { name: "Add", exact: true }).evaluate((button: HTMLElement) => button.click());
    await page.evaluate((delay) => new Promise((resolve) => setTimeout(resolve, delay)), Math.max(0, turn - 5) * 2);
    await page.close();
  }
});

test("a second tab can take the list over, with what the first one saved", async ({ page, context }) => {
  await open(page);
  await add(page, "Capers");
  const other = await context.newPage();
  await other.goto(PAGE);
  await other.getByRole("button", { name: "Carry on here" }).click();
  await expect(list(other).getByText("Capers", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Carry on here" })).toBeVisible();
  await expect(list(page)).toBeHidden();
});
