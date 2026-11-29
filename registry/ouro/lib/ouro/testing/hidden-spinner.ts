import { expect } from "vitest";
import { commands } from "vitest/browser";

const frame = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

/**
 * Checks a loading icon's hide/show cycle in full and reduced motion: still while `host` is hidden, inert, under
 * `display: none` or in a closed details' content, and running again once shown. `host` starts with `hidden`.
 * @claim "`host` starts with `hidden`." registry/ouro/components/ouro/spinner/spinner.test.tsx verify:testExists(registry/ouro/components/ouro/spinner/spinner.test.tsx::Spinner > pauses its loading animation while hidden and resumes when shown)
 */
export async function expectHiddenSpinner(icon: SVGElement, host: HTMLElement): Promise<void> {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const running = () => icon.getAnimations().some((animation) => animation.playState === "running");
  const details = document.createElement("details");
  try {
    for (const motion of ["no-preference", "reduce"] as const) {
      await commands.emulateMedia({ reducedMotion: motion });
      await frame();
      expect(running(), "hidden at mount").toBe(false);
      host.removeAttribute("hidden");
      await frame();
      const animated = getComputedStyle(icon).animationName !== "none";
      await expect.poll(running, { message: "shown" }).toBe(animated);
      host.style.display = "none";
      await frame();
      expect(running(), "display: none").toBe(false);
      host.style.display = "";
      await frame();
      await expect.poll(running, { message: "display restored" }).toBe(animated);
      for (const attribute of ["hidden", "inert"]) {
        host.setAttribute(attribute, "");
        await frame();
        expect(running(), attribute).toBe(false);
        host.removeAttribute(attribute);
        await frame();
        await expect.poll(running, { message: `${attribute} restored` }).toBe(animated);
      }
      host.before(details);
      details.append(host);
      await frame();
      expect(running(), "closed details").toBe(false);
      details.open = true;
      await frame();
      await expect.poll(running, { message: "details opened" }).toBe(animated);
      details.after(host);
      details.remove();
      details.open = false;
      host.setAttribute("hidden", "");
      await frame();
    }
  } finally {
    if (details.isConnected) {
      details.after(host);
      details.remove();
    }
    host.removeAttribute("hidden");
    await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
  }
}
