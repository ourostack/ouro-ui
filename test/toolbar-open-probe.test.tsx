import { afterEach, describe, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupStories, closeOverlay, openOverlay, overlayOpeners, renderStory, settle, story } from "./stories.tsx";
import { parkPointer } from "./story-axe.ts";

// Probe for #5654: opens Toolbar/Overflow's More again and again, logging the rail's geometry before the press,
// when aria-expanded flips and 600 ms later, and the order of the rail's own child changes, so the measure that
// removes More after it opens shows what changed first.
afterEach(async () => {
  await cleanupStories();
  await parkPointer();
});

const repeats = Number(import.meta.env["VITE_PROBE_REPEATS"] ?? 12);

function geometry(host: HTMLElement) {
  const list = host.querySelector("[role=toolbar]");
  const kids = list ? [...list.children] : [];
  const more = host.querySelector<HTMLElement>("[data-ouro-toolbar-more] button, button[aria-haspopup=menu]");
  const box = (element: Element | null) => {
    if (!element) return "none";
    const r = element.getBoundingClientRect();
    return `${r.x.toFixed(1)},${r.y.toFixed(1)} ${r.width.toFixed(1)}x${r.height.toFixed(1)}`;
  };
  const html = document.documentElement;
  const nav = host.querySelector("[role=toolbar]");
  return `kids=${kids.length} more=${box(more)} list=${box(list)} nav=${box(nav)} scrollbar=${window.innerWidth - html.clientWidth} bodyStyle="${document.body.getAttribute("style") ?? ""}" htmlStyle="${html.getAttribute("style") ?? ""}" navClass="${nav?.className.length}" moreAttrs="${more ? [...more.attributes].map((a) => `${a.name}=${a.value.slice(0, 20)}`).join(";") : ""}"`;
}

describe("rail open", () => {
  it("More", async () => {
    await page.viewport(1280, 800);
    const id = "Toolbar/Overflow";
    const lines: string[] = [];
    let removed = 0;
    for (let n = 0; n < repeats; n += 1) {
      await parkPointer();
      const host = await renderStory(story(id));
      await settle();
      const opener = overlayOpeners(id, host).find((candidate) => /More/.test(candidate.name));
      if (!opener) continue;
      const before = geometry(host);
      const start = performance.now();
      const changes: string[] = [];
      const list = host.querySelector("[role=toolbar]")!;
      const watcher = new MutationObserver((records) => {
        for (const record of records) {
          const kinds = [...record.addedNodes].map((x) => `+${(x as Element).nodeName}`).concat([...record.removedNodes].map((x) => `-${(x as Element).nodeName}`));
          if (kinds.length > 0) changes.push(`${(performance.now() - start).toFixed(0)}ms ${kinds.join("")} in ${(record.target as Element).nodeName}`);
        }
      });
      watcher.observe(list, { childList: true, subtree: true });
      let opened = "";
      try {
        await openOverlay(opener);
        opened = geometry(host);
        await new Promise((resolve) => setTimeout(resolve, 600));
        const after = geometry(host) + ` menus=${document.querySelectorAll("[role=menu]").length} focus=${document.activeElement?.tagName}`;
        lines.push(`run ${n}\n  before ${before}\n  opened ${opened}\n  after  ${after}\n  dom ${changes.join(" | ")}`);
        await closeOverlay();
      } catch (error) {
        removed += 1;
        lines.push(`run ${n} FAILED ${(error as Error).message.slice(0, 400)}\n  before ${before}\n  now    ${geometry(host)}\n  dom ${changes.join(" | ")}`);
      } finally {
        watcher.disconnect();
      }
      await cleanupStories();
    }
    throw new Error(`RAILPROBE ${repeats} rounds, failed ${removed}, differing ${lines.length}\n${lines.slice(0, 4).join("\n")}`);
  }, 600_000);
});
