import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const frame = () => new Promise((done) => requestAnimationFrame(() => done(undefined)));
const anims = (el: Element) => el.getAnimations().map((a) => {
  const t = a as CSSTransition & CSSAnimation;
  return `${t.transitionProperty ?? t.animationName ?? "?"}@${Math.round(Number(a.currentTime ?? -1))}/${Math.round(Number((a.effect?.getComputedTiming().duration) ?? 0))}:${a.playState}`;
});

it("probe: what a key changes at once on a switch, and what moves after", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  await act(async () => createRoot(host).render(<Switch label="Wi-Fi" />));
  const track = host.querySelector<HTMLElement>('[role="switch"]')!;
  const thumb = host.querySelector<HTMLElement>("[data-ouro-switch-thumb]")!;
  const read = (when: string) => ({ when, checked: track.getAttribute("aria-checked"), focused: document.activeElement === track, trackBg: getComputedStyle(track).backgroundColor, trackAnims: anims(track), thumbAnims: anims(thumb), thumbTranslate: getComputedStyle(thumb).translate, thumbScale: getComputedStyle(thumb).scale });
  track.focus();
  await frame(); await frame();
  const seen: unknown[] = [read("rest")];
  await userEvent.keyboard("{Enter>}");
  await frame(); seen.push(read("enter down +1f"));
  await userEvent.keyboard("{/Enter}");
  await new Promise((r) => setTimeout(r, 400)); seen.push(read("enter settled"));
  await userEvent.keyboard("[Space>]");
  await frame(); seen.push(read("space down +1f"));
  await userEvent.keyboard("[/Space]");
  await frame(); seen.push(read("space up +1f"));
  await new Promise((r) => setTimeout(r, 400)); seen.push(read("space settled"));
  expect(JSON.stringify(seen, null, 1)).toBe("probe");
});

it("probe: what holding Space shows on a button", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  await act(async () => createRoot(host).render(<Button onClick={() => host.setAttribute("data-clicked", String(Number(host.getAttribute("data-clicked") ?? 0) + 1))}>Dismiss</Button>));
  const button = host.querySelector<HTMLElement>("button")!;
  button.focus();
  await frame(); await frame();
  const read = (when: string) => ({ when, clicked: host.getAttribute("data-clicked"), focused: document.activeElement === button, anims: anims(button), scale: getComputedStyle(button).scale, active: button.matches(":active") });
  const seen: unknown[] = [read("rest")];
  await userEvent.keyboard("[Space>]");
  await frame(); seen.push(read("space down +1f"));
  await userEvent.keyboard("[/Space]");
  await frame(); seen.push(read("space up +1f"));
  await userEvent.keyboard("{Enter}");
  await frame(); seen.push(read("enter +1f"));
  expect(JSON.stringify(seen, null, 1)).toBe("probe");
});
