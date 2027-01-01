// Pictures of a whole website for the critic: every page a visitor can reach from the addresses given, as a phone and as a laptop shows it.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, devices, webkit, type Browser, type Page } from "playwright";
import { launchBrowser } from "../../scripts/chromium-launch.mjs";

export interface SitePicture {
  id: string;
  address: string;
  device: "phone" | "laptop";
  dark: boolean;
  file: string;
  title: string;
  /** Whether the page goes on below what the picture shows. */
  cut: boolean;
  links: string[];
}

export interface SiteLook {
  pictures: SitePicture[];
  /** Pages that were found and not looked at, so a report can't read as if they were. */
  left: string[];
  /** Whether any page looks different in dark mode, or its dark picture failed and it might. */
  dark: boolean;
}

/** A page's words, as a laptop shows them, with what it folds away opened. */
export interface SitePage {
  id: string;
  address: string;
  title: string;
  words: string;
  file: string;
}

/** Each page is cut into columns this tall, side by side, so its text stays large enough to read. */
const COLUMN = 1600;
const COLUMNS = { phone: 5, laptop: 2 };

/** Files a page links to that are no page. */
const ASSET = /\.(svg|png|jpe?g|gif|webp|ico|pdf|zip|css|m?js|json|xml|txt|mp4|mov)$/i;

const plain = (address: string) => {
  const url = new URL(address);
  url.hash = "";
  return url.href;
};

/** One page as a picture of its columns, read left to right; what is past the last column is left out and said so. */
async function sheet(page: Page, paper: Page, device: "phone" | "laptop"): Promise<{ png: Buffer; raw: string; cut: boolean }> {
  const { width, height } = await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight) {
      scrollTo(0, y);
      await new Promise((done) => setTimeout(done, 80));
    }
    scrollTo(0, 0);
    return { width: innerWidth, height: document.documentElement.scrollHeight };
  });
  const png = (await page.screenshot({ fullPage: true, scale: "css" })).toString("base64");
  const columns = Math.min(COLUMNS[device], Math.ceil(height / COLUMN));
  const cut = height > columns * COLUMN;
  await paper.setContent(
    `<!doctype html><style>body{margin:0;background:#888;display:flex;width:max-content;gap:12px;padding:12px;font:20px sans-serif}div{flex:none;width:${width}px;height:${Math.min(COLUMN, height)}px;background:url(data:image/png;base64,${png}) 0 0/${width}px no-repeat}</style>${Array.from({ length: columns }, (_, i) => `<div style="background-position-y:${-i * COLUMN}px"></div>`).join("")}${cut ? "<p>The page goes on below this.</p>" : ""}`,
  );
  return { png: await paper.locator("body").screenshot(), raw: png, cut };
}

/** Looks at every page linked from `addresses` on the same hosts, nearest first, up to `most` pages. */
export async function lookAtSite(addresses: string[], out: string, { most = 12, timeoutMs = 60000 } = {}): Promise<SiteLook> {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const hosts = new Set(addresses.map((a) => new URL(a).host));
  const given = new Set(addresses.map(plain));
  const found = [...given];
  const landed = new Set<string>();
  const pictures: SitePicture[] = [];
  const left: string[] = [];
  let dark = false;
  const open: Browser[] = [];
  try {
    const [phones, laptops] = await Promise.all([launchBrowser(webkit), launchBrowser(chromium)]);
    open.push(phones, laptops);
    const paper = await laptops.newPage();
    const phone = { ...devices["iPhone 15"], reducedMotion: "reduce" as const };
    const looks = [
      { device: "phone" as const, browser: phones, dark: false, options: phone },
      { device: "phone" as const, browser: phones, dark: true, options: { ...phone, colorScheme: "dark" as const } },
      { device: "laptop" as const, browser: laptops, dark: false, options: { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" as const } },
    ];
    let looked = 0;
    for (const address of found) {
      if (looked === most) {
        left.push(address);
        continue;
      }
      let light = "";
      let pictured = false;
      for (const look of looks) {
        // WebKit's driver crashes when one page moves between sites, so each look is a new one.
        const page = await look.browser.newPage(look.options);
        try {
          const answer = await page.goto(address, { timeout: timeoutMs });
          if (answer && !(answer.headers()["content-type"] ?? "text/html").includes("html")) {
            if (given.has(address)) throw new Error("it is a file, not a page");
            break;
          }
          const at = plain(page.url());
          // Two addresses that lead to one page are one page, and a site may live on another host than the one typed (www).
          if (!pictured && landed.has(at)) break;
          landed.add(at);
          if (given.has(address)) hosts.add(new URL(at).host);
          const { png, raw, cut } = await sheet(page, paper, look.device);
          if (look.dark && raw === light) continue;
          if (look.device === "phone" && !look.dark) light = raw;
          const ownPage = hosts.has(new URL(at).host);
          dark ||= look.dark && ownPage;
          if (!pictured) looked++;
          pictured = true;
          const id = `p${looked}-${look.device}${look.dark ? "-dark" : ""}`;
          const file = join(out, `${id}.png`);
          writeFileSync(file, png);
          const links = await page.$$eval("a[href]", (as) => as.filter((a) => a.checkVisibility()).map((a) => [(a.textContent || a.querySelector("img")?.alt || "").trim().replace(/\s+/g, " ").slice(0, 60), (a as HTMLAnchorElement).href] as const));
          pictures.push({ id, address: ownPage ? at : `${address}, which leads to ${at}`, device: look.device, dark: look.dark, file, title: await page.title(), cut, links: [...new Set(links.map(([words, to]) => `${words} → ${to}`))] });
          for (const [, to] of links) {
            if (!/^https?:/.test(to) || !URL.canParse(to) || !hosts.has(new URL(to).host) || ASSET.test(new URL(to).pathname)) continue;
            if (!found.includes(plain(to))) found.push(plain(to));
          }
        } catch (error) {
          if (given.has(address) && !pictured) throw new Error(`could not open ${address}: ${(error as Error).message.split("\n")[0]}`, { cause: error });
          left.push(pictured ? `${address} on a ${look.device}${look.dark ? " in the dark" : ""}` : address);
          if (!pictured) break;
          dark ||= look.dark;
        } finally {
          await page.close();
        }
      }
    }
  } finally {
    await Promise.all(open.map((b) => b.close()));
  }
  return { pictures, left, dark };
}

/** Reads the words of every page linked from `addresses` on the same hosts, nearest first, up to `most` pages. */
export async function readSite(addresses: string[], out: string, { most = 60, timeoutMs = 60000 } = {}): Promise<{ pages: SitePage[]; left: string[] }> {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const hosts = new Set(addresses.map((a) => new URL(a).host));
  const given = new Set(addresses.map(plain));
  const found = [...given];
  const landed = new Set<string>();
  const pages: SitePage[] = [];
  const left: string[] = [];
  const browser = await launchBrowser(chromium);
  try {
    for (const address of found) {
      if (pages.length === most) {
        left.push(address);
        continue;
      }
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
      try {
        const answer = await page.goto(address, { timeout: timeoutMs });
        if (answer && !(answer.headers()["content-type"] ?? "text/html").includes("html")) {
          if (given.has(address)) throw new Error("it is a file, not a page");
          continue;
        }
        const read = () => page.evaluate(() => {
          for (const fold of document.querySelectorAll("details")) fold.open = true;
          return { title: document.title, words: document.body.innerText.trim(), links: Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href]"), (a) => a.href) };
        });
        // A page that sends its reader on by itself is read where they end up.
        const sentOn = await page.locator('meta[http-equiv="refresh" i]').count().catch(() => 1);
        if (sentOn) await page.waitForURL((url) => plain(url.href) !== plain(answer?.url() ?? address), { timeout: 5000 }).catch(() => {});
        const { title, words, links } = await read().catch(async () => {
          await page.waitForLoadState("load", { timeout: timeoutMs });
          return read();
        });
        const at = plain(page.url());
        if (given.has(address)) hosts.add(new URL(at).host);
        if (landed.has(at) || !hosts.has(new URL(at).host)) continue;
        // An error page's words are the server's, not the site's.
        if (answer && answer.status() >= 400) {
          if (given.has(address)) throw new Error(`it answered ${answer.status()}`);
          left.push(`${address} (it answered ${answer.status()})`);
          continue;
        }
        landed.add(at);
        const id = `w${pages.length + 1}`;
        const file = join(out, `${id}.txt`);
        writeFileSync(file, `${at}\n\n${words}\n`);
        pages.push({ id, address: at, title, words, file });
        for (const to of links) {
          if (!/^https?:/.test(to) || !URL.canParse(to) || !hosts.has(new URL(to).host) || ASSET.test(new URL(to).pathname)) continue;
          if (!found.includes(plain(to))) found.push(plain(to));
        }
      } catch (error) {
        if (given.has(address)) throw new Error(`could not open ${address}: ${(error as Error).message.split("\n")[0]}`, { cause: error });
        // A link that downloads a file or opens an app leads to no page, so no words are missing.
        if (!/Download is starting|ERR_ABORTED/.test((error as Error).message)) left.push(address);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  return { pages, left };
}
