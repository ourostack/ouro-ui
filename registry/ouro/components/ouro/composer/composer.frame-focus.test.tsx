import { createRoot, type Root } from "react-dom/client";
import { userEvent } from "vitest/browser";
import { afterEach, describe, expect, it } from "vitest";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: Element[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

async function render(invalid?: boolean | "true", autoFocus = false) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<Composer label="Message" aria-invalid={invalid} autoFocus={autoFocus} onSend={() => {}} />));
  return {
    frame: host.querySelector<HTMLElement>("[data-ouro-composer-frame]")!,
    box: host.querySelector<HTMLElement>("textarea, [data-ouro-composer-editor]")!,
  };
}

describe("Composer frame focus", () => {
  it("marks its frame while the text box has focus, so the frame's styles need no :has() on the focused element", async () => {
    const { frame, box } = await render();
    expect(frame.hasAttribute("data-ouro-composer-focused")).toBe(false);
    await act(async () => box.focus());
    expect(frame.hasAttribute("data-ouro-composer-focused")).toBe(true);
    await act(async () => box.blur());
    expect(frame.hasAttribute("data-ouro-composer-focused")).toBe(false);
  });

  it("draws its focus outline from the mark while the text box has focus, and not before", async () => {
    const { frame, box } = await render();
    document.documentElement.setAttribute("data-ouro-input-seen", "");
    expect(getComputedStyle(frame).outlineStyle).toBe("none");
    await act(async () => box.focus());
    expect(getComputedStyle(frame).outlineStyle).toBe("solid");
    document.documentElement.removeAttribute("data-ouro-input-seen");
  });

  it("marks its frame at once when it mounts with focus already in its box", async () => {
    const { frame, box } = await render(undefined, true);
    await expect.poll(() => document.activeElement === box).toBe(true);
    expect(frame.hasAttribute("data-ouro-composer-focused")).toBe(true);
  });

  it("unmarks its frame when focus moves to another composer's box", async () => {
    const first = await render();
    const second = await render();
    await act(async () => first.box.focus());
    await act(async () => second.box.focus());
    expect(first.frame.hasAttribute("data-ouro-composer-focused")).toBe(false);
    expect(second.frame.hasAttribute("data-ouro-composer-focused")).toBe(true);
  });

  it("marks its frame invalid while the box is marked invalid, and only then", async () => {
    const valid = await render();
    await act(async () => valid.box.focus());
    expect(valid.frame.hasAttribute("data-ouro-composer-invalid")).toBe(false);
    const invalid = await render(true);
    await act(async () => invalid.box.focus());
    expect(invalid.frame.hasAttribute("data-ouro-composer-invalid")).toBe(true);
    expect(invalid.frame.hasAttribute("data-ouro-composer-focused")).toBe(true);
    // The string form too, as an app passing a form library's aria-invalid does.
    const written = await render("true");
    expect(written.frame.hasAttribute("data-ouro-composer-invalid")).toBe(true);
  });
});

describe("Composer shortcuts", () => {
  it("do not look up the platform while a plain key is typed, only for a key held with Meta or Control", async () => {
    const { box } = await render();
    let asked = 0;
    Object.defineProperty(navigator, "userAgentData", { configurable: true, get: () => ((asked += Number(/isApple/.test(new Error().stack ?? ""))), { platform: "macOS" }) });
    try {
      await act(async () => box.focus());
      asked = 0;
      await userEvent.keyboard("ab");
      expect(asked).toBe(0);
      await userEvent.keyboard("{Meta>}e{/Meta}");
      expect(asked).toBeGreaterThan(0);
    } finally {
      // @ts-expect-error removes the own property so the browser's own one shows again
      delete navigator.userAgentData;
    }
  });
});
