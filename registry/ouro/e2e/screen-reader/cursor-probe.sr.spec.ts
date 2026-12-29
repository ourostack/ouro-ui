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

/** Takes one suspect away from the page, and keeps it away as the menu mounts. */
const without = (page: Page, suspect: string) =>
  page.evaluate((suspect) => {
    const bar = document.querySelector<HTMLElement>('[role="menubar"]')!;
    // VoiceOver drags the mouse along, and it lands on Edit; without this every walk switches menus.
    if (suspect !== "nothing") bar.style.pointerEvents = "none";
    const each = (selector: string, act: (e: HTMLElement) => void) => document.querySelectorAll<HTMLElement>(selector).forEach(act);
    const apply = () => {
      if (suspect === "owns" || suspect === "all") each("[aria-owns]", (e) => e.removeAttribute("aria-owns"));
      if (suspect === "guards" || suspect === "all") each("[data-base-ui-focus-guard]", (e) => e.style.setProperty("display", "none"));
      if (suspect === "inert" || suspect === "all") {
        each("[aria-hidden=true]:not(svg):not([data-base-ui-focus-guard])", (e) => e.removeAttribute("aria-hidden"));
        each("[inert]", (e) => e.removeAttribute("inert"));
      }
      if (suspect === "menubar" || suspect === "all") {
        if (bar.getAttribute("role") !== null) bar.removeAttribute("role");
        for (const trigger of bar.querySelectorAll("button")) if (trigger.getAttribute("role") !== null) trigger.removeAttribute("role");
      }
      if (suspect === "expanded" || suspect === "all") each("[aria-expanded]", (e) => { e.removeAttribute("aria-expanded"); e.removeAttribute("aria-haspopup"); e.removeAttribute("aria-controls"); });
    };
    new MutationObserver(apply).observe(document.documentElement, { childList: true, subtree: true, attributes: true });
    apply();
  }, suspect);

/** The page's structure around the open menu, without its styling. */
const outline = (page: Page) =>
  page.evaluate(() => {
    const walk = (e: Element, depth: number): string[] => {
      if (depth > 9 || e.matches("script, style, svg")) return [];
      const attrs = ["role", "aria-hidden", "inert", "aria-owns", "aria-expanded", "aria-modal", "tabindex", "id", "data-base-ui-focus-guard", "data-base-ui-inert"].filter((a) => e.hasAttribute(a)).map((a) => `${a}=${e.getAttribute(a)}`).join(" ");
      return [`${" ".repeat(depth)}<${e.tagName.toLowerCase()} ${attrs}> ${getComputedStyle(e).overflowY === "visible" ? "" : `overflow=${getComputedStyle(e).overflowY}`}`, ...[...e.children].flatMap((c) => walk(c, depth + 1))];
    };
    return walk(document.body, 0).join("\n");
  });

for (const [kind, story, name, first] of [["bar", storyIds.menuBar, "File", /^New recipe/], ["menu", storyIds.menu, null, null]] as const)
  test.describe(kind, () => {
    test.use({ storyId: story });
    for (const suspect of kind === "bar" ? ["nothing", "pointer", "owns", "guards", "inert", "menubar", "expanded", "all"] : ["nothing-menu"])
      test(`cursor probe ${kind} without ${suspect}`, async ({ page, sr }) => {
        test.setTimeout(420_000);
        const trigger = name ? page.getByRole("menuitem", { name, exact: true }) : page.locator("[aria-haspopup=menu]").first();
        try {
        await startReading(sr, page);
        await recordAll(page);
        await said(sr, () => trigger.focus(), "focus to the trigger");
        if (kind === "bar") await without(page, suspect);
        await page.waitForTimeout(1500);
        await said(sr, async () => {
          await page.keyboard.press("Enter");
          if (first) await expect(page.getByRole("menuitem", { name: first })).toBeFocused();
          else await expect(page.getByRole("menu")).toBeVisible();
        }, "it opens");
        console.log(`[probe] ${suspect} outline\n${await outline(page)}`);
        for (const wait of [0, 1000, 2000]) {
          await page.waitForTimeout(wait);
          console.log(`[probe] ${suspect} +${wait} | item "${await sr.itemText().catch(() => "failed")}" | said ${JSON.stringify((await sr.spokenPhraseLog().catch(() => [])).slice(-6))}`);
        }
        console.log(`[probe] ${suspect} opened | ${await events(page)}`);
        await runSpoken(sr, page, suspect, ">>>>v>>");
        } catch (error) {
          console.log(`[probe] ${suspect} stopped: ${String(error).slice(0, 300)}`);
        }
      });
  });
