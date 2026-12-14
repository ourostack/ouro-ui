import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: Element[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

async function render(invalid?: boolean) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<Composer label="Message" aria-invalid={invalid} />));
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

  it("marks its frame invalid while the box is marked invalid, and only then", async () => {
    const valid = await render();
    await act(async () => valid.box.focus());
    expect(valid.frame.hasAttribute("data-ouro-composer-invalid")).toBe(false);
    const invalid = await render(true);
    await act(async () => invalid.box.focus());
    expect(invalid.frame.hasAttribute("data-ouro-composer-invalid")).toBe(true);
    expect(invalid.frame.hasAttribute("data-ouro-composer-focused")).toBe(true);
  });
});
