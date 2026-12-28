import { test } from "../ouro-fixtures";
import { openStory } from "./story";

for (const hold of [0, 80]) {
  test(`space held ${hold} ms`, async ({ page }) => {
    const out: string[] = [];
    for (let run = 0; run < 8; run++) {
      await openStory(page, "chat-modelpicker--more-models");
      await page.evaluate(() => {
        const log: string[] = ((window as unknown as { log: string[] }).log = []);
        for (const type of ["keydown", "keyup", "click", "focusin"]) document.addEventListener(type, (event) => log.push(`${type}@${(event.target as HTMLElement).dataset["ouroPart"] ?? (event.target as HTMLElement).tagName}`), true);
      });
      await page.getByRole("button", { name: /^Model/ }).click();
      await page.getByRole("menuitemradio", { name: /^Claude Sonnet 5/ }).focus();
      await page.waitForTimeout(300);
      await page.keyboard.press("Space", { delay: hold });
      await page.waitForTimeout(800);
      out.push(`${await page.getByRole("menuitem", { name: /^Effort/ }).count()} ${(await page.evaluate(() => (window as unknown as { log: string[] }).log)).slice(-6).join(" ")}`);
    }
    console.log(`SPACE ${test.info().project.name} hold ${hold}:\n${out.join("\n")}`);
  });
}
