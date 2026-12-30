import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import guide from "@/docs/guides/composed-ui.md?raw";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import FirstCard from "./fixtures/a2ui/first-card";
import source from "./fixtures/a2ui/first-card.tsx?raw";

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
});

describe("the Composed UI guide's first A2UI card", () => {
  it("is the code this test runs, with an app's import paths", () => {
    expect(guide).toContain(`\`\`\`tsx\n${source.replaceAll("@/registry/ouro/", "@/")}\`\`\`\n`);
  });

  it("draws the card and sends the pressed button's action with its input", async () => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root!.render(<FirstCard />));
    await expect.element(page.getByRole("heading", { level: 2, name: "Lemon orzo" })).toBeVisible();
    await expect.element(page.getByText("Ready in 25 minutes.")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Save recipe" }));
    await expect.element(page.getByText('save_recipe: {"recipe":"rcp_lemon_orzo"}')).toBeVisible();
  });
});
