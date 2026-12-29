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

/** Changes one suspect in how focus leaves the open menu, and keeps it changed. */
const change = (page: Page, suspect: string) =>
  page.evaluate((suspect) => {
    const bar = document.querySelector<HTMLElement>('[role="menubar"]');
    // VoiceOver drags the mouse along, and it lands on Edit; without this every walk switches menus.
    if (bar) bar.style.pointerEvents = "none";
    const each = (selector: string, act: (e: HTMLElement) => void) => document.querySelectorAll<HTMLElement>(selector).forEach(act);
    const triggers = '[role="menubar"] button';
    const apply = () => {
      if (suspect === "guards hidden") each('[data-base-ui-focus-guard][data-type="inside"][role]', (e) => { e.removeAttribute("role"); e.setAttribute("aria-hidden", "true"); });
      if (suspect === "guards gone") each("[data-base-ui-focus-guard]", (e) => e.style.setProperty("display", "none"));
      if (suspect === "unhidden") {
        each("[aria-hidden=true]:not(svg):not([data-base-ui-focus-guard])", (e) => e.removeAttribute("aria-hidden"));
        each("[inert]", (e) => e.removeAttribute("inert"));
      }
      if (suspect === "no expanded") each(`${triggers}[aria-expanded]`, (e) => { e.removeAttribute("aria-expanded"); e.removeAttribute("aria-haspopup"); e.removeAttribute("aria-controls"); });
      if (suspect === "no bar roles" && bar) { if (bar.hasAttribute("role")) bar.removeAttribute("role"); each("[data-ouro=menubar] button[role]", (e) => e.removeAttribute("role")); bar.querySelectorAll("button[role]").forEach((e) => e.removeAttribute("role")); }
      if (suspect === "popup not a menu") each('[role="menu"], [role="menu"] [role="menuitem"]', (e) => e.setAttribute("role", "group"));
    };
    new MutationObserver(apply).observe(document.documentElement, { childList: true, subtree: true, attributes: true });
    apply();
    if (suspect === "closes") document.addEventListener("focusin", (event) => {
      const from = event.relatedTarget as Element | null;
      const target = event.target as HTMLElement;
      if (from?.hasAttribute("data-base-ui-focus-guard") && target.closest('[role="menubar"]') && target.getAttribute("aria-expanded") === "true") target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
  }, suspect);

for (const [kind, story, moves, suspects] of [
  ["bar", storyIds.menuBar, "<<<>>", ["nothing", "closes", "guards hidden", "guards gone", "unhidden", "no expanded", "no bar roles", "popup not a menu"]],
  ["menu", storyIds.menu, "<<<>>", ["nothing"]],
] as const)
  test.describe(kind, () => {
    test.use({ storyId: story });
    for (const suspect of suspects)
      test(`back probe ${kind}: ${suspect}`, async ({ page, sr }) => {
        test.setTimeout(300_000);
        const name = `${kind}: ${suspect}`;
        const trigger = kind === "bar" ? page.getByRole("menuitem", { name: "File", exact: true }) : page.locator("[aria-haspopup=menu]").first();
        const popup = page.locator("[data-ouro=menu]").last();
        try {
          await startReading(sr, page);
          await recordAll(page);
          await said(sr, () => trigger.focus(), "focus to the trigger");
          await change(page, suspect);
          await said(sr, async () => {
            await page.keyboard.press("Enter");
            await expect(popup).toBeVisible();
          }, "it opens");
          await page.waitForTimeout(2000);
          console.log(`[probe] ${name} opened | item "${await sr.itemText().catch(() => "failed")}" | focus ${await where(page)}`);
          await events(page);
          await runSpoken(sr, page, name, moves);
        } catch (error) {
          console.log(`[probe] ${name} stopped: ${String(error).slice(0, 300)}`);
        }
      });
  });
