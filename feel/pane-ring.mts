import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { buildAll, work } from "./engines.mts";
import { launchBrowser } from "../scripts/chromium-launch.mjs";

const variant = process.env.VARIANT ?? "unnamed";
const out = resolve(process.env.OUT ?? ".tmp/pane-ring", variant);
mkdirSync(out, { recursive: true });
await buildAll();
const root = resolve(join(work, "page"));
const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
const server = createServer((request, response) => {
  const path = resolve(root, "." + decodeURIComponent((request.url ?? "/").split("?")[0]!));
  if (!path.startsWith(root + sep) || !existsSync(path) || !statSync(path).isFile()) return void response.writeHead(404).end();
  response.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" });
  createReadStream(path).pipe(response);
}).listen(0, "127.0.0.1");
await new Promise((done) => server.once("listening", done));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/corners.html`;

const playwright = await import("playwright");
const rows: unknown[] = [];
for (const engine of ["webkit", "chromium"] as const) {
  const browser = await launchBrowser(playwright[engine]);
  for (const width of [900, 360]) {
    const page = await browser.newPage({ viewport: { width, height: 700 }, deviceScaleFactor: 2 });
    await page.goto(url);
    const offsets: Record<string, string> = { inset: "-2px", outset: "2px", deeper: "-3px" };
    await page.addStyleTag({ content: `[data-ouro-part="pinned-toggle"]:focus-visible{outline-offset:${offsets[variant] ?? "-2px"} !important}` });
    await page.waitForFunction(() => Boolean((window as never as { ouroFeelCalls?: unknown }).ouroFeelCalls));
    for (const story of ["conversation-pane/Compact", "conversation-pane/LocalizedPin"]) {
      for (const scheme of ["light", "dark"] as const) {
        for (const edge of ["top", "bottom"] as const) {
          try {
            await page.evaluate(async ([s, c]) => {
              const calls = (window as never as { ouroFeelCalls: Record<string, (...a: unknown[]) => Promise<unknown>> }).ouroFeelCalls;
              await calls.mount!(s);
              await calls.set!("rest", c, "own");
            }, [story, scheme] as const);
            await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
            for (let i = 0; i < 12; i++) {
              await page.keyboard.press("Tab");
              if (await page.evaluate(() => document.activeElement?.getAttribute("data-ouro-part") === "pinned-toggle")) break;
            }
            const result = await page.evaluate(async (which) => {
              const frames = () => new Promise<void>((d) => requestAnimationFrame(() => requestAnimationFrame(() => d())));
              const toggle = document.querySelector<HTMLElement>('[data-ouro-part="pinned-toggle"]')!;
              const header = document.querySelector<HTMLElement>('[data-slot="conversation-pane-header"]')!;
              const scroller = [...header.querySelectorAll<HTMLElement>("*")].find((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight) ?? [...header.querySelectorAll<HTMLElement>("*")].find((el) => /auto|scroll/.test(getComputedStyle(el).overflowY));
              if (scroller) scroller.scrollTop = which === "top" ? 0 : scroller.scrollHeight;
              await frames();
              const focused = document.activeElement === toggle;
              const style = getComputedStyle(toggle);
              const offset = parseFloat(style.outlineOffset) || 0;
              const ringWidth = parseFloat(style.outlineWidth) || 0;
              const box = toggle.getBoundingClientRect();
              const outer = { left: box.left - offset - ringWidth, right: box.right + offset + ringWidth, top: box.top - offset - ringWidth, bottom: box.bottom + offset + ringWidth };
              const inner = { left: box.left - offset, right: box.right + offset, top: box.top - offset, bottom: box.bottom + offset };
              const clips = [header, scroller].filter(Boolean).map((el) => el!.getBoundingClientRect());
              const clip = { left: Math.max(...clips.map((r) => r.left)), right: Math.min(...clips.map((r) => r.right)), top: Math.max(...clips.map((r) => r.top)), bottom: Math.min(...clips.map((r) => r.bottom)) };
              const clipped = { left: Math.max(0, clip.left - outer.left), right: Math.max(0, outer.right - clip.right), top: Math.max(0, clip.top - outer.top), bottom: Math.max(0, outer.bottom - clip.bottom) };
              const title = toggle.querySelector<HTMLElement>('[data-slot="conversation-pane-pin-title"]')!;
              const range = document.createRange();
              range.selectNodeContents(title);
              const lines = [...range.getClientRects()];
              const icon = toggle.querySelector<HTMLElement>('[data-slot="conversation-pane-pin-icon"]')!.getBoundingClientRect();
              const textLeft = Math.min(...lines.map((r) => r.left));
              const textTop = Math.min(...lines.map((r) => r.top));
              const textBottom = Math.max(...lines.map((r) => r.bottom));
              const clearance = { textLeft: textLeft - inner.left, iconRight: inner.right - icon.right, textTop: textTop - inner.top, textBottom: inner.bottom - textBottom, iconTop: icon.top - inner.top, iconBottom: inner.bottom - icon.bottom };
              const canvas = document.createElement("canvas");
              canvas.width = canvas.height = 1;
              const context = canvas.getContext("2d", { willReadFrequently: true })!;
              const rgba = (color: string) => {
                context.clearRect(0, 0, 1, 1);
                context.fillStyle = "#000";
                context.fillStyle = color;
                context.fillRect(0, 0, 1, 1);
                const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
                return [r!, g!, b!, a! / 255];
              };
              let background = [255, 255, 255];
              const layers: number[][] = [];
              for (let el: Element | null = toggle; el; el = el.parentElement) {
                const c = rgba(getComputedStyle(el).backgroundColor);
                if (c[3]! > 0) layers.push(c);
                if (c[3] === 1) break;
              }
              for (const c of layers.reverse()) background = background.map((v, i) => c[3]! * c[i]! + (1 - c[3]!) * v);
              const ring = rgba(style.outlineColor);
              const ringOver = ring.slice(0, 3).map((v, i) => ring[3]! * v + (1 - ring[3]!) * background[i]!);
              const lum = (c: number[]) => {
                const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
                return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
              };
              const [hi, lo] = [lum(ringOver), lum(background)].sort((a, b) => b - a);
              return {
                focused,
                scroll: scroller ? { top: scroller.scrollTop, height: scroller.scrollHeight, client: scroller.clientHeight } : null,
                outline: { style: style.outlineStyle, offset, width: ringWidth, color: style.outlineColor },
                clipped,
                clearance,
                contrast: Math.round(((hi! + 0.05) / (lo! + 0.05)) * 100) / 100,
                headerBox: header.getBoundingClientRect().toJSON(),
              };
            }, edge);
            const header = (result as { headerBox: { x: number; y: number; width: number; height: number } }).headerBox;
            const name = `${engine}-${width}-${story.split("/")[1]}-${scheme}-${edge}`;
            await page.screenshot({ path: join(out, `${name}.png`), clip: { x: Math.max(0, header.x - 8), y: Math.max(0, header.y - 8), width: header.width + 16, height: header.height + 16 }, animations: "disabled" });
            rows.push({ engine, width, story, scheme, edge, ...(result as object) });
          } catch (error) {
            rows.push({ engine, width, story, scheme, edge, error: String(error) });
          }
        }
      }
    }
    await page.close();
  }
  await browser.close();
}
server.close();
writeFileSync(join(out, "ring.json"), JSON.stringify({ variant, rows }, null, 1));
console.log(`${rows.length} cases written to ${join(out, "ring.json")}`);
