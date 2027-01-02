import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { commands } from "vitest/browser";
import { OuroApp } from "@/registry/ouro/components/ouro/ouro-app/ouro-app";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

it("sends a tap to the app's shared code as a pointer press", async () => {
  const name = `test-${crypto.randomUUID()}`;
  const pressed = vi.fn();
  const host = document.createElement("div");
  host.style.padding = "40px";
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<OuroApp name={name} appVersion="1" brain={(message) => {
      if (message.type === "event") pressed(message);
      return message.type === "start" ? { v: 3, tree: { id: "save", component: "Screen.Button", props: { label: "Save", size: "sm" }, children: [] } } : { v: 3 };
    }} />));
    await expect.poll(async () => { await act(async () => {}); return host.querySelector("button"); }).not.toBeNull();
    await commands.tap('[data-ouro-screen-node="save"]');
    await expect.poll(() => pressed.mock.calls).toMatchObject([[{ id: "save", event: "press", origin: "pointer" }]]);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    indexedDB.deleteDatabase(`ouro-app:${name}`);
  }
});
