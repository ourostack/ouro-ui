import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { Dialog } from "@/registry/ouro/components/ouro/dialog/dialog";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { forceSquircleFallback } from "./squircle-fallback";

it.each(["light", "dark"])("Dialog preserves its exposed inherited fallback corners in %s", async (scheme) => {
  await page.viewport(1100, 800);
  const wasDark = document.documentElement.classList.contains("dark");
  document.documentElement.classList.toggle("dark", scheme === "dark");
  const restore = forceSquircleFallback();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(
      <Dialog title="Method" open onOpenChange={() => {}}>
        {Array.from({ length: 48 }, (_, index) => <p key={index}>Step {index + 1}. Simmer the tomatoes and peppers.</p>)}
      </Dialog>,
    ));
    await expect.poll(() => {
      const popup = document.querySelector<HTMLElement>('[data-ouro="dialog"]');
      return popup && !popup.hasAttribute("data-starting-style") && popup.getAnimations().length === 0;
    }).toBe(true);
    const popup = document.querySelector<HTMLElement>('[data-ouro="dialog"]')!;
    const body = popup.querySelector<HTMLElement>('[data-slot="dialog-body"]')!;
    const scroller = popup.querySelector<HTMLElement>("[data-ouro-dialog-content]")!;
    const outer = getComputedStyle(popup);
    const inner = getComputedStyle(body);
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    expect(parseFloat(outer.getPropertyValue("--sq-bl"))).toBeGreaterThan(0);
    expect(inner.getPropertyValue("--sq-bl")).toBe(outer.getPropertyValue("--sq-bl"));
    expect(inner.borderBottomLeftRadius).toBe(outer.borderBottomLeftRadius);
    expect(inner.borderTopLeftRadius).toBe("0px");
    const masks: object[] = [];
    const visit = (rules: CSSRuleList, conditions: string[]) => {
      for (const rule of rules) {
        if (rule instanceof CSSStyleRule && rule.style.getPropertyValue("--sq-clip")) {
          masks.push({ selectorEnd: rule.selectorText.slice(-250), matches: body.matches(rule.selectorText), conditions });
        }
        if (rule instanceof CSSGroupingRule) visit(rule.cssRules, rule instanceof CSSSupportsRule ? [...conditions, `${rule.conditionText}=${CSS.supports(rule.conditionText)}`] : conditions);
      }
    };
    for (const style of document.querySelectorAll("style")) if (style.sheet) visit(style.sheet.cssRules, []);
    expect(inner.clipPath, JSON.stringify({
      inheritedPath: inner.getPropertyValue("--sq-clip"),
      outerClip: outer.clipPath,
      supportsShape: CSS.supports("clip-path", "shape(from 0 0, close)"),
      rawStyleCount: [...document.querySelectorAll("style")].filter((style) => /--sq-clip\s*:/.test(style.textContent ?? "")).length,
      masks,
    })).not.toBe("none");
    expect(getComputedStyle(scroller).borderBottomLeftRadius).toBe(inner.borderBottomLeftRadius);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    restore();
    document.documentElement.classList.toggle("dark", wasDark);
  }
});
