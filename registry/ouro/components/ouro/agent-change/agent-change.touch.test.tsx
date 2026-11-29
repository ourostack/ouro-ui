import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { commands } from "vitest/browser";
import { AgentChange } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
});

it("keeps wrapped Undo and Dismiss touch targets separate", async () => {
  const undo = vi.fn();
  const dismiss = vi.fn();
  host = document.createElement("div");
  host.style.cssText = "width: 128px; margin: 40px";
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(
    <AgentChange
      change={{ summary: "Task alerts: off to on", by: "Your agent" }}
      onDismiss={dismiss}
      onUndo={undo}
      dismissLabel="Dismiss settings"
    >
      Settings
    </AgentChange>,
  ));
  expect(matchMedia("(pointer: coarse)").matches).toBe(true);
  const buttons = [...host.querySelectorAll<HTMLButtonElement>('[data-ouro-part="undo"], [data-ouro-part="dismiss"]')];
  expect(buttons).toHaveLength(2);
  expect(buttons[1]!.getBoundingClientRect().top).toBeGreaterThan(buttons[0]!.getBoundingClientRect().top);
  for (const button of buttons) {
    const rect = button.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    for (const [dx, dy] of [[0, 0], [0, -21], [0, 21], [-21, 0], [21, 0]] as const) {
      expect(document.elementFromPoint(x + dx, y + dy)?.closest("button"), `${button.textContent} at ${dx},${dy}`).toBe(button);
    }
  }
  await commands.tap('[data-ouro-part="undo"]');
  await commands.tap('[data-ouro-part="dismiss"]');
  expect(undo).toHaveBeenCalledOnce();
  expect(dismiss).toHaveBeenCalledOnce();
});
