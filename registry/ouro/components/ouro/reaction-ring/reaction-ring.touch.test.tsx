import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { commands, page } from "vitest/browser";
import { ReactionRing } from "@/registry/ouro/components/ouro/reaction-ring/reaction-ring";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

let root: Root;
let host: HTMLDivElement;

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove();
});

it("taps a reaction once and swallows an outside tap including its trailing click", async () => {
  const press = vi.fn();
  const behind = vi.fn();
  host = document.createElement("div");
  host.style.padding = "40px";
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<>
    <button style={{ position: "fixed", left: "50%", top: "50%", width: 80, height: 80, transform: "translate(-50%, -50%)" }} onClick={behind}>Behind</button>
    <ReactionRing label="React" reactions={[{ id: "fire", label: "Fire", emoji: "🔥" }]} onPress={press} />
  </>));
  await commands.tap('[data-ouro="reaction-ring"]');
  await commands.tap('[data-ouro="reaction"]');
  expect(press).toHaveBeenCalledOnce();
  expect(press.mock.calls[0]?.[0]).toBe("fire");
  await commands.tap('[data-ouro="reaction-ring"]');
  await commands.tap("[data-ring-backdrop]");
  expect(behind).not.toHaveBeenCalled();
  await expect.element(page.getByRole("button", { name: "React" })).toHaveFocus();
});
