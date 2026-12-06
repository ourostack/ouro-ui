import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

describe("Message whole-pixel lines", () => {
  it.each(["chat", "post"] as const)("draws a %s message's text on whole-pixel line boxes at a 14px size, so rows stack on the pixel grid", async (variant) => {
    const host = document.createElement("div");
    host.style.fontSize = "14px";
    document.body.append(host);
    const root = createRoot(host);
    await act(() => {
      root.render(
        <Message role="assistant" variant={variant} name="Ana" subject={variant === "post" ? "Notes" : undefined}>
          Hello there
        </Message>,
      );
    });
    const content = host.querySelector<HTMLElement>("[data-ouro-message-content]")!;
    const lineHeight = parseFloat(getComputedStyle(content).lineHeight);
    expect(lineHeight).toBeGreaterThan(0);
    expect(Number.isInteger(lineHeight)).toBe(true);
    expect(Number.isInteger(content.getBoundingClientRect().height)).toBe(true);
    await act(() => root.unmount());
    host.remove();
  });
});
