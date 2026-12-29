import { expect, type Page } from "@playwright/test";
import { pressTab } from "../ouro/story";
import { said, startReading, test, type ScreenReader } from "./screen-reader";
import { storyIds } from "./stories";

type VO = ScreenReader & { stopInteracting(o?: unknown): Promise<void>; interact(o?: unknown): Promise<void> };

const where = (page: Page) =>
  page.evaluate(() => {
    const e = document.activeElement as HTMLElement | null;
    return e === null ? "null" : `${e.tagName.toLowerCase()}[${e.getAttribute("role") ?? ""}] "${(e.textContent ?? "").trim().slice(0, 24)}"${e.hasAttribute("data-base-ui-focus-guard") ? " GUARD" : ""}`;
  });

async function step(sr: ScreenReader, page: Page, label: string, act: () => Promise<unknown>) {
  try {
    await act();
    const phrase = await sr.lastSpokenPhrase();
    const item = await sr.itemText().catch((e: unknown) => `failed: ${String(e).slice(0, 80)}`);
    console.log(`[probe] ${label} | said "${phrase}" | item "${item}" | focus ${await where(page)} | menus ${await page.getByRole("menu").count()}`);
  } catch (error) {
    console.log(`[probe] ${label} | threw ${String(error).slice(0, 200)}`);
  }
}

async function walk(sr: ScreenReader, page: Page, name: string, moves: string) {
  const vo = sr as VO;
  let n = 0;
  for (const move of moves) {
    const label = `${name} ${++n}${move}`;
    if (move === ">") await step(sr, page, label, () => vo.next({ capture: true } as never));
    if (move === "<") await step(sr, page, label, () => vo.previous({ capture: true } as never));
    if (move === "v") await step(sr, page, label, () => vo.interact({ capture: true }));
    if (move === "^") await step(sr, page, label, () => vo.stopInteracting({ capture: true }));
  }
}


/** Logs each focus move and each menu that opens or closes, guards named by where they sit, so a stop's cause shows. */
const record = (page: Page) =>
  page.evaluate(() => {
    const log: string[] = ((window as never as { probeLog: string[] }).probeLog = []);
    const name = (e: Element) => {
      const guard = e.hasAttribute("data-base-ui-focus-guard");
      if (!guard) return `${e.tagName.toLowerCase()}[${e.getAttribute("role") ?? ""}]"${(e.getAttribute("aria-label") ?? e.textContent ?? "").trim().slice(0, 14)}"`;
      const beside = (e.previousElementSibling ?? e.nextElementSibling)?.getAttribute("role") ?? "?";
      return `GUARD(role=${e.getAttribute("role")},hidden=${e.getAttribute("aria-hidden")},type=${e.getAttribute("data-type")},beside=${beside})`;
    };
    document.addEventListener("focusin", (event) => log.push(`in ${name(event.target as Element)}`), true);
    let menus = document.querySelectorAll('[role="menu"]').length;
    new MutationObserver(() => {
      const now = document.querySelectorAll('[role="menu"]').length;
      if (now !== menus) log.push(`menus ${menus}->${(menus = now)}`);
    }).observe(document.body, { childList: true, subtree: true });
  });
const events = (page: Page) => page.evaluate(() => (window as never as { probeLog: string[] }).probeLog.splice(0).join("; "));

/** Hides every guard as it mounts, to compare with the page as shipped. */
const hideGuards = (page: Page) =>
  page.evaluate(() => {
    const hide = () => {
      for (const guard of document.querySelectorAll('[data-base-ui-focus-guard][role]')) {
        guard.removeAttribute("role");
        guard.setAttribute("aria-hidden", "true");
      }
    };
    new MutationObserver(hide).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["role"] });
    hide();
  });

async function run(sr: ScreenReader, page: Page, name: string, moves: string) {
  await page.waitForTimeout(2000);
  console.log(`[probe] ${name} start | item "${await sr.itemText().catch(() => "failed")}" | focus ${await where(page)} | ${await events(page)}`);
  for (const [n, move] of [...moves].entries()) {
    await walk(sr, page, `${name} ${n + 1}`, move);
    await page.waitForTimeout(700);
    console.log(`[probe] ${name} ${n + 1} events | ${await events(page)}`);
  }
}

/** Logs, with times, every trusted key, pointer and focus event and which menu triggers read as open. */
const recordAll = (page: Page) =>
  page.evaluate(() => {
    const log: string[] = ((window as never as { probeLog: string[] }).probeLog = []);
    const at = () => Math.round(performance.now());
    const name = (e: EventTarget | null) => {
      if (!(e instanceof Element)) return "document";
      const guard = e.hasAttribute("data-base-ui-focus-guard") ? "GUARD " : "";
      return `${guard}${e.tagName.toLowerCase()}[${e.getAttribute("role") ?? ""}]"${(e.getAttribute("aria-label") ?? e.textContent ?? "").trim().slice(0, 12)}"`;
    };
    for (const type of ["keydown", "keyup", "pointerover", "pointerdown", "mousedown", "click", "focusin", "focusout"])
      document.addEventListener(type, (event) => {
        const extra = event instanceof KeyboardEvent ? ` ${event.ctrlKey ? "ctrl+" : ""}${event.altKey ? "alt+" : ""}${event.key}` : event instanceof MouseEvent ? ` ${event.clientX},${event.clientY}` : event instanceof FocusEvent ? ` from ${name(event.relatedTarget)}` : "";
        log.push(`${at()} ${type}${event.isTrusted ? "" : "(script)"}${extra} ${name(event.target)}`);
      }, true);
    const open = () => [...document.querySelectorAll('[role="menubar"] [aria-expanded="true"]')].map((e) => e.textContent).join("+") || "none";
    let was = open();
    new MutationObserver(() => {
      const now = open();
      if (now !== was) log.push(`${at()} OPEN ${was}->${(was = now)}`);
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
  });

async function runSpoken(sr: ScreenReader, page: Page, name: string, moves: string) {
  const vo = sr as VO;
  for (const [n, move] of [...moves].entries()) {
    const label = `${name} ${n + 1}${move}`;
    if (move === "f") await step(sr, page, label, () => said(sr, () => page.getByRole("menuitem", { name: "File", exact: true }).focus(), label));
    else await walk(sr, page, label, move);

    await page.waitForTimeout(1000);
    console.log(`[probe] ${label} events | ${await events(page)}`);
  }
}

test.describe("bar", () => {
  test.use({ storyId: storyIds.menuBar });
  for (const round of [0, 1])
    for (const [way, moves] of [["script", ">>>>>"], ["tab", ">>>>>"], ["tab", "<<<<>>>>"], ["tab", "v>v>>>"], ["tab", "f>>>>"], ["none", "f"]] as const)
      test(`cursor probe bar ${way}${round} ${moves}`, async ({ page, sr }) => {
        test.setTimeout(420_000);
        const tag = `${way}${round}[${moves}]`;
        const file = page.getByRole("menuitem", { name: "File", exact: true });
        const bounds = await file.boundingBox();
        console.log(`[probe] ${tag} File at ${JSON.stringify(bounds)}; bar: ${await page.getByRole("menubar").ariaSnapshot()}`.replaceAll("\n", " "));
        if (way === "tab")
          await page.getByRole("menubar").evaluate((bar) => {
            const before = document.createElement("button");
            before.textContent = "Before the bar";
            bar.before(before);
          });
        await startReading(sr, page);
        await recordAll(page);
        if (way === "tab") {
          await said(sr, () => page.getByRole("button", { name: "Before the bar" }).focus(), "on Before");
          await said(sr, () => pressTab(page), "Tab to File");
        } else await said(sr, () => file.focus(), "focus to File");
        await said(sr, async () => {
          await page.keyboard.press("Enter");
          await expect(page.getByRole("menuitem", { name: /^New recipe/ })).toBeFocused();
        }, "File opens");
        await page.getByRole("menu").evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)));
        console.log(`[probe] ${tag} start | item "${await sr.itemText().catch(() => "failed")}" | ${await events(page)}`);
        await runSpoken(sr, page, tag, moves);
      });
});
