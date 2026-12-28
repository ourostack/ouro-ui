import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import ComposerDemo from "./composer.demo";

describe("ComposerDemo", () => {
  it("shows rich writing, long compose and people suggestions, and sends the reply", async () => {
    const host = document.createElement("div");
    host.style.width = "390px";
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(<ComposerDemo />));
      const findEditor = () => host.querySelector<HTMLElement>("[data-ouro-composer-editor][data-lexical-editor]");
      await expect.poll(findEditor).not.toBeNull();
      const editor = findEditor()!;
      expect(editor.querySelector("strong")).not.toBeNull();
      expect(editor.querySelector("ol > li")).not.toBeNull();
      const expand = host.querySelector<HTMLButtonElement>('[aria-label="Long compose"]')!;
      expect(expand.getAttribute("aria-pressed")).toBe("false");
      await userEvent.click(expand);
      expect(expand.getAttribute("aria-pressed")).toBe("true");

      editor.focus();
      await userEvent.keyboard(" @Jor");
      await expect.poll(() => document.querySelector('[role="option"]')?.textContent).toContain("Jordan");
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => editor.textContent).toContain("@Jordan Lee");
      await userEvent.keyboard("{Control>}{Enter}{/Control}");
      await expect.poll(() => host.querySelector('[data-ouro="message"]')?.textContent).toContain("@Jordan Lee");
      expect(host.querySelector('[data-ouro="message"] strong')?.textContent).toBe("rye loaf");
      expect(host.querySelector('[data-ouro="message"] ol > li')).not.toBeNull();
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
