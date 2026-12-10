import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { ConversationList } from "@/registry/ouro/components/ouro/conversation-list/conversation-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
it("diag 5802 chromium transition", async () => {
  const host = document.createElement("div");
  host.style.width = "360px";
  document.body.append(host);
  const root = createRoot(host);
  const items = [
    { id: "ana", title: "Ana Lind", section: "pinned" },
    { id: "trail", title: "Trail crew", section: "recent" },
    { id: "garden", title: "Garden club", section: "recent" },
  ];
  await act(async () => root.render(<ConversationList label="Chats" items={items} sections={[{ id: "pinned", title: "Pinned" }, { id: "recent", title: "Recent" }]} onSelect={() => {}} />));
  const headers = [...host.querySelectorAll<HTMLButtonElement>('[data-ouro-part="section"]')];
  const recent = headers[1]!;
  const list = host.querySelector<HTMLElement>('[data-slot="conversation-list-section-rows"][aria-label="Recent"]')!;
  const panel = list.parentElement!.parentElement!.parentElement!;
  const log: string[] = [];
  const cs = () => { const s = getComputedStyle(panel); return `tp=${s.transitionProperty} td=${s.transitionDuration} gtr=${s.gridTemplateRows} disp=${s.display} open=${panel.hasAttribute("data-open")} hidden=${panel.getAttribute("hidden")} anims=${panel.getAnimations().length} docAnims=${document.getAnimations().length} vis=${document.visibilityState} rm=${matchMedia("(prefers-reduced-motion: reduce)").matches} rect=${Math.round(panel.getBoundingClientRect().height)}`; };
  log.push("before " + cs());
  panel.addEventListener("transitionrun", (e) => log.push(`transitionrun ${(e as TransitionEvent).propertyName}`));
  panel.addEventListener("transitioncancel", (e) => log.push(`transitioncancel ${(e as TransitionEvent).propertyName}`));
  panel.addEventListener("transitionend", (e) => log.push(`transitionend ${(e as TransitionEvent).propertyName}`));
  panel.style.transitionDuration = "60s";
  recent.click();
  log.push("after click sync " + cs());
  await Promise.resolve();
  log.push("after microtask " + cs());
  await frame();
  log.push("after frame " + cs());
  await frame();
  log.push("after frame2 " + cs());
  await new Promise((r) => setTimeout(r, 300));
  log.push("after 300ms " + cs());
  expect(log.join("\n")).toBe("");
});
