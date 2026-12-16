import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Runs in Chromium and WebKit.

const seen = vi.hoisted(() => ({ initials: [] as unknown[] }));
vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return {
    ...react,
    useState: ((initial: unknown) => {
      seen.initials.push(initial);
      return (react.useState as (initial: unknown) => unknown)(initial);
    }) as typeof react.useState,
  };
});

const roots: Root[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) root.unmount();
  document.body.replaceChildren();
});

async function mount(conversation: string, value?: string) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  const show = (next: string, text?: string) =>
    act(async () => root.render(<Composer label="Message" conversation={next} {...(text !== undefined ? { value: text, onValueChange: () => {} } : {})} onSend={() => {}} />));
  await show(conversation, value);
  return show;
}

describe("Composer conversation switch", () => {
  it("renders once when a controlled box switches conversation", async () => {
    const show = await mount("a", "typed");
    seen.initials.length = 0;
    await show("b", "typed");
    expect(seen.initials.filter((initial) => initial === "b")).toHaveLength(1);
  });

  it("still renders again when a box that holds its own text switches conversation", async () => {
    const show = await mount("a");
    seen.initials.length = 0;
    await show("b");
    expect(seen.initials.filter((initial) => initial === "b")).toHaveLength(2);
  });
});
