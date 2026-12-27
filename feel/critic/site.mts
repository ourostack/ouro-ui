// Pictures of a whole website for the critic: every page a visitor can reach from the addresses given, as a phone and as a laptop shows it.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, devices, webkit, type Browser, type Page } from "playwright";

export interface SitePicture {
  id: string;
  address: string;
  device: "phone" | "laptop";
  dark: boolean;
  file: string;
  title: string;
  links: string[];
}

export interface SiteLook {
  pictures: SitePicture[];
  /** Pages that were found and not looked at, so a report can't read as if they were. */
  left: string[];
  /** Whether any page looks different in dark mode. */
  dark: boolean;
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
async function sheet(page: Page, paper: Page, device: "phone" | "laptop"): Promise<{ png: Buffer; raw: string }> {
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
  const cut = height > columns * COLUMN ? "<p>The page goes on below this.</p>" : "";
  await paper.setContent(
    `<style>body{margin:0;background:#888;display:inline-flex;gap:12px;padding:12px;font:20px sans-serif}div{width:${width}px;height:${Math.min(COLUMN, height)}px;background:url(data:image/png;base64,${png}) 0 0/${width}px no-repeat}</style>${Array.from({ length: columns }, (_, i) => `<div style="background-position-y:${-i * COLUMN}px"></div>`).join("")}${cut}`,
  );
  return { png: await paper.locator("body").screenshot(), raw: png };
}

/** Looks at every page linked from `addresses` on the same hosts, nearest first, up to `most` pages. */
export async function lookAtSite(addresses: string[], out: string, { most = 12, timeoutMs = 60000 } = {}): Promise<SiteLook> {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const hosts = new Set(addresses.map((a) => new URL(a).host));
  const found = addresses.map(plain);
  const pictures: SitePicture[] = [];
  const left: string[] = [];
  let dark = false;
  const open: Browser[] = [];
  try {
    const [phones, laptops] = await Promise.all([webkit.launch(), chromium.launch()]);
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
          if (answer && !(answer.headers()["content-type"] ?? "text/html").includes("html")) break;
          const { png, raw } = await sheet(page, paper, look.device);
          if (look.dark && raw === light) continue;
          if (look.device === "phone" && !look.dark) light = raw;
          const ownPage = hosts.has(new URL(page.url()).host);
          dark ||= look.dark && ownPage;
          if (!pictured) looked++;
          pictured = true;
          const id = `p${looked}-${look.device}${look.dark ? "-dark" : ""}`;
          const file = join(out, `${id}.png`);
          writeFileSync(file, png);
          const links = await page.$$eval("a[href]", (as) => as.filter((a) => a.checkVisibility()).map((a) => [(a.textContent || a.querySelector("img")?.alt || "").trim().replace(/\s+/g, " ").slice(0, 60), (a as HTMLAnchorElement).href] as const));
          pictures.push({ id, address: ownPage ? address : `${address}, which leads to ${page.url()}`, device: look.device, dark: look.dark, file, title: await page.title(), links: [...new Set(links.map(([words, to]) => `${words} → ${to}`))] });
          for (const [, to] of links) {
            if (!/^https?:/.test(to) || !hosts.has(new URL(to).host) || ASSET.test(new URL(to).pathname)) continue;
            if (!found.includes(plain(to))) found.push(plain(to));
          }
        } catch (error) {
          if (addresses.map(plain).includes(address)) throw new Error(`could not open ${address}: ${(error as Error).message.split("\n")[0]}`);
          left.push(pictured ? `${address} on a ${look.device}${look.dark ? " in the dark" : ""}` : address);
          break;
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
