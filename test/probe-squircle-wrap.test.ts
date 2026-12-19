import { afterEach, beforeAll, expect, it } from "vitest";
import { commands, server } from "vitest/browser";
import { findSquirclePaint, type PaintClip } from "@/registry/ouro/check/squircle-paint";

const state = window as unknown as { __ouroPaintCapture?: (clip: PaintClip) => Promise<string> };
let host: HTMLDivElement;
beforeAll(() => {
  state.__ouroPaintCapture = (clip) => commands.squircleCapture(clip);
});
afterEach(() => host?.remove());

const css = `
  blockquote { margin:0; width:368px; font:16px/1.85 sans-serif; padding:0; }
  code { font:0.875rem monospace; background:#e6dfcc; padding:0.15em 0.4em; border-radius:4.806px; corner-shape:squircle;
    --sq-tl:8.74px; --sq-tr:8.74px; --sq-br:8.74px; --sq-bl:8.74px; overflow-wrap:normal; word-break:normal; }
  .tok { white-space:nowrap; } .tok-long { display:inline-block; max-width:100%; white-space:normal; overflow-wrap:anywhere; word-break:normal; }
`;
const long = "curl -s https://example.test/path/to/the/very/long/endpoint.json | jq .items | xargs -n1 echo then another/long/path/segment/here";
const tl = (t: string) => `<span class="tok tok-long">${t.replace(/\//g, "/<wbr>")}</span>`;
const tk = (t: string) => `<span class="tok">${t}</span>`;
const variants: Record<string, string> = {
  inlineBlockMid: `<blockquote>Run <code class="code-long">${tk("curl")} ${tk("-s")} ${tl("https://example.test/path/to/the/very/long/endpoint.json")} ${tk("|")} ${tk("jq")} ${tl("items/with/another/long/segment/here/please.json")} ${tk("done")}</code> ok.</blockquote>`,
  inlineBlockStart: `<blockquote>Please run the following <code class="code-long">${tl("src/components/ouro/some-long-directory/another-long-name/file.tsx")} ${tk("then")} ${tl("other/long/path/segment/number/two/file.json")}</code> now.</blockquote>`,
  leakSolo: `<blockquote><code class="code-long" style="position:relative">${tl("src/components/ouro/some-long-directory/another-long-name/file-with-long-name.tsx")}<i style="position:absolute;left:0;top:0;width:6px;height:6px;background:#f00"></i></code> next.</blockquote>`,
  inlineBlockSolo: `<blockquote><code class="code-long">${tl("src/components/ouro/some-long-directory/another-long-name/file-with-long-name.tsx")}</code> next.</blockquote>`,
};

for (const [name, html] of Object.entries(variants)) {
  it(`probe ${name}`, async () => {
    host = document.createElement("div");
    host.style.cssText = "position:fixed;left:22px;top:40px";
    host.innerHTML = `<style>${css}</style>${html}`;
    document.body.append(host);
    const code = host.querySelector("code")!;
    const o = code.getBoundingClientRect();
    const rects = [...code.getClientRects()].map((r) => `${(r.left - o.left).toFixed(1)},${(r.top - o.top).toFixed(1)} ${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
    const diag: unknown[] = [];
    (window as unknown as { __diag?: unknown[] }).__diag = diag;
    const issues = await findSquirclePaint();
    const kids = [...code.querySelectorAll("*")].map((k) => { const r = k.getBoundingClientRect(); return `${k.tagName}.${k.className} ${(r.left - o.left).toFixed(1)},${(r.top - o.top).toFixed(1)} ${r.width.toFixed(1)}x${r.height.toFixed(1)} abs`; });
    await server.commands.writeFile(`probe-diag-${name}.json`, JSON.stringify({ name, origin: [o.left, o.top], rects, kids, box: [o.width, o.height], issues: issues.map((i) => i.detail), diag: diag.slice(0, 6), count: diag.length }, null, 1));
  }, 30_000);
}
