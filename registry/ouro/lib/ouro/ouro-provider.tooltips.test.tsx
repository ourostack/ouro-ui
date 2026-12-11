import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Tooltip } from "@/registry/ouro/components/ouro/tooltip/tooltip";
import { OuroProvider } from "@/registry/ouro/lib/ouro/ouro-provider";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const provider = vi.hoisted(() => ({ renders: 0 }));

vi.mock("@base-ui/react/tooltip", async (original) => {
  const actual = await original<typeof import("@base-ui/react/tooltip")>();
  return {
    ...actual,
    Tooltip: {
      ...actual.Tooltip,
      Provider: (props: { children?: ReactNode }) => {
        provider.renders += 1;
        return props.children;
      },
    },
  };
});

const roots: Root[] = [];
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  document.body.replaceChildren();
  provider.renders = 0;
});

const tooltip = () => document.querySelector<HTMLElement>('[data-ouro="tooltip"]');

async function mount(node: ReactNode) {
  const host = document.body.appendChild(document.createElement("div"));
  host.style.padding = "120px 400px";
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
}

describe("OuroProvider tooltips", () => {
  it("renders no Base UI Tooltip.Provider, and tooltips still group, so a neighbour opens at once", async () => {
    await mount(
      <OuroProvider>
        <Tooltip content="First">
          <Button>One</Button>
        </Tooltip>
        <Tooltip content="Second">
          <Button>Two</Button>
        </Tooltip>
      </OuroProvider>,
    );
    expect(provider.renders).toBe(0);
    const [one, two] = [...document.querySelectorAll<HTMLElement>('[data-ouro="button"]')];
    await userEvent.hover(one!);
    await expect.poll(() => tooltip()?.textContent).toBe("First");
    await userEvent.hover(two!);
    await expect.poll(() => tooltip()?.textContent).toBe("Second");
    expect(tooltip()!.getAttribute("data-instant")).not.toBeNull();
  });
});
