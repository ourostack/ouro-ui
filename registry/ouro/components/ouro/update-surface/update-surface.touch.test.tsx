import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { UpdateSurface } from "@/registry/ouro/components/ouro/update-surface/update-surface";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

let host: HTMLElement | undefined;
afterEach(() => host?.remove());

describe("UpdateSurface on a coarse pointer", () => {
  it("gives every button a 44px hit area", async () => {
    host = document.createElement("div");
    document.body.append(host);
    await act(async () =>
      createRoot(host!).render(<UpdateSurface state="updateAvailable" appName="Tandem" version="1.4" onDownload={() => {}} onOpenRelease={() => {}} />),
    );
    const buttons = [...host.querySelectorAll("button")];
    expect(buttons.length).toBe(2);
    for (const button of buttons) {
      const box = button.getBoundingClientRect();
      const reach = Math.max(0, (44 - box.height) / 2 - 1);
      const x = box.left + box.width / 2;
      expect(document.elementFromPoint(x, box.top - reach)?.closest("button")).toBe(button);
      expect(document.elementFromPoint(x, box.bottom + reach)?.closest("button")).toBe(button);
    }
  });
});
