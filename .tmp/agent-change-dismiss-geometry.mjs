import { chromium, webkit } from "playwright";

const scroll = ':is([aria-label="Settings options"], [data-testid="settings-scroll"])';
const variants = [
  ["current", ""],
  ...[20, 24, 26, 28, 30, 32, 36].map((padding) =>
    [`padding-${padding}`, `${scroll} { padding-bottom: ${padding}px !important; }`]),
  ["active-32-dismissed-24", `${scroll} { padding-bottom: 24px !important; } ${scroll}:has([data-ouro-part="dismiss"]) { padding-bottom: 32px !important; }`],
];

async function settle(page, scroller) {
  await scroller.evaluate(async (element) => {
    let previous = -1;
    let stable = 0;
    while (stable < 6) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      stable = element.scrollTop === previous ? stable + 1 : 0;
      previous = element.scrollTop;
    }
  });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function geometry(scroller) {
  return scroller.evaluate((element) => {
    const viewport = element.getBoundingClientRect();
    const top = viewport.top + element.clientTop;
    const bottom = top + element.clientHeight;
    const rect = (item) => {
      const bounds = item.getBoundingClientRect();
      return { top: Math.round(bounds.top - top), bottom: Math.round(bounds.bottom - top), height: Math.round(bounds.height) };
    };
    const rows = [...element.querySelectorAll('[data-ouro="switch"]')].map((row) => {
      const bounds = row.getBoundingClientRect();
      const visible = Math.min(bounds.bottom, bottom) - Math.max(bounds.top, top);
      return { text: row.textContent.trim(), ...rect(row), clipped: visible > 1 && (bounds.top < top + 4 || bounds.bottom > bottom - 4) };
    });
    const receipt = element.querySelector(".sticky");
    const parent = element.querySelector('[data-ouro="agent-change"]');
    const highlight = element.querySelector('[data-ouro-part="highlight"]');
    const style = getComputedStyle(element);
    return {
      scrollTop: Math.round(element.scrollTop), clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight, snap: style.scrollSnapType, paddingTop: style.scrollPaddingBlockStart,
      parent: parent && { ...rect(parent), align: getComputedStyle(parent).scrollSnapAlign },
      receipt: receipt && rect(receipt), highlight: highlight && { ...rect(highlight), align: getComputedStyle(highlight).scrollSnapAlign },
      rows,
    };
  });
}

for (const [engine, browserType] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await browserType.launch({ headless: true });
  try {
    for (const example of ["site", "fixture"]) {
      for (const height of [500, 844]) {
       for (const [name, css] of example === "site" ? variants.slice(0, 1) : variants) {
        const page = await browser.newPage({ viewport: { width: 390, height }, ignoreHTTPSErrors: true });
        await page.goto(example === "site" ? "https://127.0.0.1:46174/docs/agent-change/" : "http://127.0.0.1:46175/?story=journey", { waitUntil: "networkidle" });
        if (css) await page.addStyleTag({ content: css });
        if (example === "fixture") {
          await page.getByRole("button", { name: "Replay change" }).focus();
          await page.evaluate(() => window.agentChangeProof.turnOnAlerts());
        } else {
          await page.getByRole("button", { name: "Replay change" }).click();
        }
        const scroller = page.locator(scroll);
        const setting = page.getByRole("switch", { name: "Task alerts" });
        await setting.and(page.locator('[aria-checked="true"]')).waitFor();
        await page.waitForFunction(() => {
          const highlight = document.querySelector('[data-ouro-part="highlight"]');
          return highlight && getComputedStyle(highlight).opacity === "0";
        });
        await settle(page, scroller);
        const active = await geometry(scroller);
        await page.getByRole("button", { name: "Dismiss" }).click();
        await page.getByRole("button", { name: "Dismiss" }).waitFor({ state: "detached" });
        await settle(page, scroller);
        const dismissed = await geometry(scroller);
        console.log(JSON.stringify({ engine, example, height, variant: name, active, dismissed }));
        await page.close();
       }
      }
    }
  } finally {
    await browser.close();
  }
}
