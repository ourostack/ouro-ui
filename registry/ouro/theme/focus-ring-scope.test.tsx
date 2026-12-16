import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";

const mounted: Array<() => void> = [];
afterEach(() => {
  for (const undo of mounted.splice(0)) undo();
  document.documentElement.removeAttribute("data-ouro-input-seen");
});

async function mount(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(node));
  mounted.push(() => {
    root.unmount();
    host.remove();
  });
  return host;
}

describe("Focus ring suppression scope", () => {
  it("leaves the outline of a container that is not a field alone when its input is focused", async () => {
    const style = document.createElement("style");
    style.textContent = "[data-probe-box]{outline:2px solid red}";
    document.head.append(style);
    mounted.push(() => style.remove());
    const host = await mount(
      <div data-ouro="stack" data-probe-box>
        <div data-ouro="stack" data-probe-box>
          <input aria-label="probe" />
        </div>
      </div>,
    );
    host.querySelector("input")!.focus();
    const boxes = host.querySelectorAll<HTMLElement>("[data-probe-box]");
    expect(getComputedStyle(boxes[0]!).outlineStyle).toBe("solid");
    expect(getComputedStyle(boxes[1]!).outlineStyle).toBe("solid");
  });

  it("still hides a field's own ring before the keyboard is used", async () => {
    const host = await mount(<TextField label="Name" />);
    host.querySelector("input")!.focus();
    const cue = host.querySelector<HTMLElement>(".ouro-field-cue, [data-ouro-input-group]")!;
    expect(getComputedStyle(cue).outlineStyle).toBe("none");
  });
});
