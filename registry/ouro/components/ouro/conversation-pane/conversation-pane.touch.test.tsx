import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { ConversationPane } from "@/registry/ouro/components/ouro/conversation-pane/conversation-pane";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { PaneHeader } from "@/registry/ouro/components/ouro/pane-header/pane-header";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

let root: Root;
let host: HTMLDivElement;

async function render(children: ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(children));
}

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

it("keeps a conversation pin's touch target and long title within a short phone's header", async () => {
  await render(
    <ConversationPane
      label="Crew conversation"
      style={{ height: 320, width: 280 }}
      header={<PaneHeader title="Crew" />}
      pinned={{ title: "Meeting in progress with the whole crew", children: <Button>Join meeting</Button> }}
      composer={<Composer label="Message" onSend={() => {}} />}
    >
      <Message name="Ana" role="assistant">Ready to set sail?</Message>
    </ConversationPane>,
  );
  const toggle = host.querySelector<HTMLElement>('[data-ouro-part="pinned-toggle"]')!;
  await expect.poll(() => toggle.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  expect(toggle.scrollWidth).toBeLessThanOrEqual(toggle.clientWidth);
  const header = host.querySelector<HTMLElement>('[data-slot="conversation-pane-header"]')!;
  expect(header.getBoundingClientRect().height).toBeLessThanOrEqual(64);
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  expect(header.getBoundingClientRect().bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().top);
  await page.getByRole("button", { name: "Meeting in progress with the whole crew" }).click();
  await expect.element(page.getByRole("button", { name: "Join meeting" })).toBeVisible();
  expect(header.getBoundingClientRect().bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().top);
});
