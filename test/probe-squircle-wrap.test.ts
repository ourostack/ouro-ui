import { afterEach, beforeAll, expect, it } from "vitest";
import { commands } from "vitest/browser";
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
  .tok { white-space:nowrap; }
`;
const long = "curl -s https://example.test/path/to/the/very/long/endpoint.json | jq .items | xargs -n1 echo then another/long/path/segment/here";
const variants: Record<string, string> = {
  wrapped: `<blockquote>Run <code>${long.replace(/\//g, "/<wbr>")}</code> to see it.</blockquote>`,
  sliver: `<blockquote>Run the thing now please <code><wbr>${"abcdefghij/".repeat(8).replace(/\//g, "/<wbr>")}tail words follow</code> ok.</blockquote>`,
  spans: `<blockquote>Run <code>${long.split(" ").map((w) => `<span class="tok">${w}</span>`).join(" ")}</code> ok.</blockquote>`,
};

for (const [name, html] of Object.entries(variants)) {
  it(`probe ${name}`, async () => {
    host = document.createElement("div");
    host.style.cssText = "position:fixed;left:22px;top:40px";
    host.innerHTML = `<style>${css}</style>${html}`;
    document.body.append(host);
    const code = host.querySelector("code")!;
    const rects = [...code.getClientRects()].map((r) => `${r.left.toFixed(1)},${r.top.toFixed(1)} ${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
    const issues = await findSquirclePaint();
    expect.soft(`PROBE ${name} rects=${rects.length} [${rects.join(" | ")}] issues=${JSON.stringify(issues.map((i) => i.detail))}`).toBe("");
  }, 30_000);
}
