import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { Dialog } from "@/registry/ouro/components/ouro/dialog/dialog";
import { loadSheet, useLoadedSheet } from "@/registry/ouro/components/ouro/sheet/sheet-loader";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// This file imports no sheet itself, so the sheet's code arrives only through sheet-loader.ts, as it does in an app whose
// first load leaves it out. The first load is held, then fails, to show a failed load keeps the wide form and is tried again.

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
  await page.viewport(1280, 800);
});

const popup = () => document.querySelector<HTMLElement>("[data-ouro-presentation]");

function Harness({ open }: { open: boolean }) {
  const { failed } = useLoadedSheet(false);
  return (
    <>
      <output data-failed={String(failed)} />
      <Dialog title="Edit recipe" open={open} onOpenChange={() => {}}>
        <input aria-label="Name" />
      </Dialog>
    </>
  );
}
const lastFailed = () => host?.querySelector("output")?.dataset.failed === "true";

async function render(open: boolean) {
  if (!root) {
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
  }
  await act(async () => root!.render(<Harness open={open} />));
}

describe("the sheet's code loads only once a narrow window could want it", () => {
  it("draws the wide form when the load fails, and tries again, and an overlay that opened before the code came keeps its form until it closes", async () => {
    let fail: (error: Error) => void = () => {};
    const first = loadSheet(() => new Promise((_, reject) => (fail = reject)));
    await page.viewport(390, 844);
    await render(true);
    expect(popup()?.getAttribute("data-ouro-presentation")).toBe("dialog");
    await act(async () => {
      fail(new Error("made-up network failure"));
      await first.catch(() => {});
    });
    expect(lastFailed()).toBe(true);
    expect(popup()?.getAttribute("data-ouro-presentation")).toBe("dialog");

    await act(async () => void (await loadSheet()));
    expect(lastFailed()).toBe(false);
    expect(popup()?.getAttribute("data-ouro-presentation")).toBe("dialog");

    await render(false);
    await expect.poll(() => popup()).toBeNull();
    await render(true);
    await expect.poll(() => popup()?.getAttribute("data-ouro-presentation")).toBe("sheet");
  });
});
