import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { commands } from "vitest/browser";
import { OuroScreen } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

it("sends a real touch on the screen button as a pointer press", async () => {
  const tree: ComposedNode = { id: "save", component: "Screen.Button", props: { label: "Save", size: "sm" }, children: [] };
  const onEvent = vi.fn(() => tree);
  const host = document.createElement("div");
  host.style.padding = "40px";
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<OuroScreen catalog={screenCatalog()} tree={tree} onEvent={onEvent} onProblems={() => {}} />));
    expect(matchMedia("(pointer: coarse)").matches).toBe(true);
    await commands.tap('[data-ouro-screen-node="save"]');
    await expect.poll(() => onEvent.mock.calls.length).toBe(1);
    expect(onEvent).toHaveBeenCalledWith({ id: "save", event: "press", origin: "pointer" });
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
