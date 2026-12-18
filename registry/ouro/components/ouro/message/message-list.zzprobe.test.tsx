import { afterAll, beforeAll, expect, it } from "vitest";
import { page } from "vitest/browser";
import { applyThemeFixture } from "@/test/theme-fixtures.ts";
import { cleanupStories, renderStory, setScheme, story } from "@/test/stories.tsx";

let remove: () => void = () => {};
beforeAll(() => {
  remove = applyThemeFixture("nova");
});
afterAll(() => remove());

it("probe nova geometry", async () => {
  await page.viewport(1280, 800);
  const out: unknown[] = [];
  for (const scheme of ["light"] as const) {
    setScheme(scheme);
    const host = await renderStory(story("ConversationFind/LongConversationFindOnly"));
    await new Promise((r) => setTimeout(r, 1500));
    const jump = host.querySelector<HTMLElement>('[data-ouro-part="jump"]');
    const r = (el: Element | null) => { const b = el?.getBoundingClientRect(); return b && { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
    const rows = [...host.querySelectorAll<HTMLElement>("[data-ouro=message]")].map((m) => {
      const bubble = [...m.querySelectorAll<HTMLElement>("div")].find((d) => /max-w-full/.test(d.className));
      return { id: m.id, text: m.textContent?.slice(0, 20), row: r(m), bubble: r(bubble ?? null) };
    }).filter((x) => x.row && x.row.b > 100 && x.row.t < 400);
    const jr = jump?.getBoundingClientRect();
    const hits = jr ? [0.1, 0.5, 0.9].flatMap((fx) => [0.1, 0.5, 0.9].map((fy) => { const el = document.elementFromPoint(jr.left + jr.width * fx, jr.top + jr.height * fy); return `${fx},${fy}:${el === jump || jump?.contains(el) ? "jump" : el?.tagName + ":" + (el?.textContent ?? "").slice(0, 12)}`; })) : null;
    out.push({ scheme, jump: r(jump), pos: jump && getComputedStyle(jump).position, jumpParentPos: jump?.parentElement && getComputedStyle(jump.parentElement).position, rows, hits });
    await cleanupStories();
  }
  expect.fail("PROBE " + JSON.stringify(out));
});
