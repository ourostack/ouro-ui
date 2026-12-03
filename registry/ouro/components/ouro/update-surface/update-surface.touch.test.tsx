import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { UpdateSurface } from "@/registry/ouro/components/ouro/update-surface/update-surface";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

let host: HTMLElement | undefined;
afterEach(() => host?.remove());

describe("UpdateSurface on a coarse pointer", () => {
  it("makes every button at least 44px tall", async () => {
    host = document.createElement("div");
    document.body.append(host);
    await act(async () =>
      createRoot(host!).render(<UpdateSurface state="updateAvailable" appName="Tandem" version="1.4" onDownload={() => {}} onOpenRelease={() => {}} />),
    );
    const buttons = [...host.querySelectorAll("button")];
    expect(buttons.length).toBe(2);
    for (const button of buttons) expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  });
});
