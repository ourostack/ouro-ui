import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Lightbox } from "@/registry/ouro/components/ouro/lightbox/lightbox";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { watchSquircleHosts } from "@/registry/ouro/lib/ouro/squircle-size";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { forceSquircleFallback } from "./squircle-fallback";

it("keeps joined Message corners and squares a phone Lightbox in the same fallback", async () => {
  const restore = forceSquircleFallback();
  const stopSizing = watchSquircleHosts();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await page.viewport(390, 844);
    await act(async () => root.render(
      <>
        <MessageList label="Conversation" style={{ height: 300 }}>
          <Message variant="chat" role="user" name="Mara">First</Message>
          <Message variant="chat" role="user" name="Mara" continued>Second</Message>
        </MessageList>
        <Lightbox label="Photos" images={[{ src: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10'/%3E", alt: "Photo" }]} />
      </>,
    ));
    const bubble = host.querySelectorAll<HTMLElement>("[data-ouro-message-content]")[1]!;
    await expect.poll(() => bubble.style.getPropertyValue("--sq-m")).toMatch(/px$/);
    const style = getComputedStyle(bubble);
    const corners = ["tl", "tr", "br", "bl"].map((key) => parseFloat(style.getPropertyValue(`--sq-${key}`)));
    expect(corners[0]).toBeGreaterThan(0);
    expect(corners[1]).toBeGreaterThan(0);
    expect(corners[1]).toBeLessThan(corners[0]!);
    expect(corners.slice(2)).toEqual([corners[0], corners[0]]);
    await userEvent.click(host.querySelector<HTMLButtonElement>('[data-ouro-part="thumbnail"]')!);
    await expect.poll(() => document.querySelector('[data-ouro="dialog"]')).not.toBeNull();
    const popup = getComputedStyle(document.querySelector('[data-ouro="dialog"]')!);
    expect(["tl", "tr", "br", "bl"].map((key) => popup.getPropertyValue(`--sq-${key}`).trim())).toEqual(["0px", "0px", "0px", "0px"]);
    expect(popup.borderRadius).toBe("0px");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    stopSizing();
    restore();
    await page.viewport(1280, 800);
  }
});
