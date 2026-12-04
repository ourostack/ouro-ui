import { createRoot, type Root } from "react-dom/client";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UpdateChit } from "@/registry/ouro/components/ouro/update-surface/update-surface";
import { updateStates } from "@/registry/ouro/components/ouro/update-surface/update-surface-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: Element[] = [];
async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return host;
}
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
});

describe("UpdateChit", () => {
  it("claims a popup only when the app says whether it is expanded", async () => {
    const plain = await render(<UpdateChit state="readyToRelaunch" onOpen={() => {}} />);
    const bare = plain.querySelector("[data-ouro-update-chit]")!;
    expect(bare.hasAttribute("aria-haspopup")).toBe(false);
    expect(bare.hasAttribute("aria-expanded")).toBe(false);
    const open = await render(<UpdateChit state="readyToRelaunch" onOpen={() => {}} expanded />);
    const popup = open.querySelector("[data-ouro-update-chit]")!;
    expect(popup.getAttribute("aria-haspopup")).toBe("dialog");
    expect(popup.getAttribute("aria-expanded")).toBe("true");
  });

  it("shows for a ready or available update and for no other state", async () => {
    for (const state of updateStates) {
      const host = await render(<UpdateChit state={state} onOpen={() => {}} />);
      const shown = state === "readyToRelaunch" || state === "updateAvailable";
      expect(host.querySelector("[data-ouro-update-chit]") !== null).toBe(shown);
    }
  });

  it("says the version, opens the surface when pressed, and tells a popover it is expanded", async () => {
    const onOpen = vi.fn();
    const host = await render(<UpdateChit state="readyToRelaunch" version="1.4" onOpen={onOpen} expanded={false} />);
    const chit = host.querySelector("button")!;
    expect(chit.textContent).toBe("Update 1.4 ready");
    expect(chit.getAttribute("aria-expanded")).toBe("false");
    expect(chit.getAttribute("data-ax-action")).toBe("open-update");
    await act(async () => chit.click());
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("words each state, and takes translated words", async () => {
    const words = async (node: ReactNode) => (await render(node)).querySelector("button")!.textContent;
    expect(await words(<UpdateChit state="readyToRelaunch" onOpen={() => {}} />)).toBe("Update ready");
    expect(await words(<UpdateChit state="updateAvailable" onOpen={() => {}} />)).toBe("Update available");
    expect(await words(<UpdateChit state="updateAvailable" version="2" onOpen={() => {}} />)).toBe("Update 2 available");
    expect(await words(<UpdateChit state="readyToRelaunch" onOpen={() => {}} labels={{ ready: "Bereit" }} />)).toBe("Bereit");
    expect(await words(<UpdateChit state="updateAvailable" onOpen={() => {}} labels={{ available: "Neu" }} />)).toBe("Neu");
  });
});
