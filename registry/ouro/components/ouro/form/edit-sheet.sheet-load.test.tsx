import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { EditSheet } from "@/registry/ouro/components/ouro/form/edit-sheet";
import { loadSheet } from "@/registry/ouro/components/ouro/sheet/sheet-loader";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Runs in Chromium and WebKit. This file imports no sheet itself, so the sheet's code arrives only through sheet-loader.ts,
// as it does in an app whose first load leaves it out. It holds that code back, which is what made edit-sheet.test.tsx's
// phone test see a dialog (#5538): that test now loads the code before it opens.

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
  await page.viewport(1280, 800);
});

const popup = () => document.querySelector<HTMLElement>('[role="dialog"]');
const presentation = () => popup()?.getAttribute("data-ouro-presentation");

describe("EditSheet before the sheet's code is here", () => {
  it("opens on a phone as a dialog that still saves, stays one when the code comes, and is a sheet when it opens again", async () => {
    let arrive: () => void = () => {};
    const held = new Promise<void>((resolve) => (arrive = resolve));
    const first = loadSheet(async () => {
      await held;
      return import("@/registry/ouro/components/ouro/sheet/sheet-lazy");
    });
    const onSubmit = vi.fn();
    await page.viewport(390, 844);
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    await act(async () =>
      root!.render(
        <EditSheet title="Edit recipe" onSubmit={onSubmit} trigger={<Button>Edit</Button>}>
          <TextField label="Name" name="name" defaultValue="Pasta" />
        </EditSheet>,
      ),
    );
    const trigger = () => page.getByRole("button", { name: "Edit" });

    await userEvent.click(trigger());
    await expect.poll(presentation).toBe("dialog");
    expect(popup()!.querySelector("form")).not.toBeNull();
    await act(async () => {
      arrive();
      await first;
    });
    // Still open, it keeps the form it opened with, so the editor doesn't change under the person.
    expect(presentation()).toBe("dialog");
    await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenCalledOnce();
    await expect.poll(popup).toBeNull();

    await userEvent.click(trigger());
    await expect.poll(presentation).toBe("sheet");
    expect(popup()!.querySelector("form")).not.toBeNull();
  });
});
