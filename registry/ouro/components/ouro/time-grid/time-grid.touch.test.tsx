import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { TimeGrid } from "@/registry/ouro/components/ouro/time-grid/time-grid";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Runs in the `touch` project: Chromium as a 390x844 phone with a coarse pointer.

let root: Root | undefined;
const nodes: Element[] = [];
afterEach(async () => {
  await act(async () => root?.unmount());
  for (const node of nodes.splice(0)) node.remove();
});

// An event's coarse-pointer hit area expands its button's ::before to 44px, so it adds no element and leaves ::after free for squircle corners.
function hitArea(button: HTMLElement) {
  expect(button.querySelector("[data-ouro-touch-target]")).toBeNull();
  const before = getComputedStyle(button, "::before");
  expect(before.display).toBe("block");
  return { width: parseFloat(before.width), height: parseFloat(before.height) };
}

it("gives a short event a 44px touch target, and the hours more room on a phone", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  nodes.push(host);
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <TimeGrid
        label="Team calendar"
        view="day"
        date="2026-03-12"
        timeZone="America/New_York"
        now="2026-03-12T08:00:00-04:00"
        events={[{ id: "standup", title: "Standup", start: "2026-03-12T09:30:00-04:00", end: "2026-03-12T09:45:00-04:00" }]}
      />,
    ),
  );
  expect(host.querySelector<HTMLElement>("[data-ouro-time-grid-body]")!.offsetHeight).toBe(56 * 24);
  const event = host.querySelector<HTMLElement>("[data-ouro-event-key]")!;
  event.scrollIntoView({ block: "center" });
  const box = event.getBoundingClientRect();
  const target = hitArea(event);
  expect(target.height).toBeGreaterThanOrEqual(44);
  expect(target.width).toBeGreaterThanOrEqual(44);
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2;
  for (const [x, y] of [
    [cx, cy - 21],
    [cx, cy + 21],
  ] as const) {
    expect(document.elementFromPoint(x, y)?.closest("[data-ouro-event-key]")).toBe(event);
  }
});

it("uses the touch hour for event lines on the first paint", () => {
  const host = document.createElement("div");
  document.body.append(host);
  nodes.push(host);
  root = createRoot(host);
  const RealResizeObserver = globalThis.ResizeObserver;
  class SilentResizeObserver implements ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = SilentResizeObserver;
  try {
    flushSync(() =>
      root!.render(
        <TimeGrid label="Team calendar" view="day" date="2026-03-12" timeZone="America/New_York" now="2026-03-12T08:00:00-04:00"
          events={[{ id: "sync", title: "Sync", start: "2026-03-12T09:00:00-04:00", end: "2026-03-12T09:40:00-04:00" }]} />,
      ),
    );
    expect(host.querySelector<HTMLElement>("[data-ouro-event-key] > span > span[style]")?.style.getPropertyValue("--ouro-lines")).toBe("2");
  } finally {
    globalThis.ResizeObserver = RealResizeObserver;
  }
});

it("gives a background event's thin bar a 44px touch target that leaves the person's own events theirs", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  nodes.push(host);
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <TimeGrid
        label="Team calendar"
        view="week"
        date="2026-03-12"
        timeZone="America/New_York"
        now="2026-03-12T08:00:00-04:00"
        events={[{ id: "own", title: "Design review", start: "2026-03-12T10:00:00-04:00", end: "2026-03-12T11:00:00-04:00" }]}
        backgroundEvents={[{ id: "hands", title: "All hands", start: "2026-03-12T10:00:00-04:00", end: "2026-03-12T11:00:00-04:00" }]}
      />,
    ),
  );
  const [own, bar] = [...host.querySelectorAll<HTMLElement>("[data-ouro-event-key]")];
  bar!.scrollIntoView({ block: "center" });
  const target = hitArea(bar!);
  expect(target.width).toBeGreaterThanOrEqual(44);
  const box = bar!.getBoundingClientRect();
  expect(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest("[data-ouro-event-key]")).toBe(bar);
  const ownBox = own!.getBoundingClientRect();
  expect(document.elementFromPoint(ownBox.left + 2, ownBox.top + ownBox.height / 2)?.closest("[data-ouro-event-key]")).toBe(own);
});

it("gives the +N chip a 44px touch target that the chip itself answers", async () => {
  const host = document.createElement("div");
  host.style.width = "216px";
  document.body.append(host);
  nodes.push(host);
  root = createRoot(host);
  const events = Array.from({ length: 6 }, (_, index) => ({ id: `e${index}`, title: `Meeting ${index}`, start: "2026-03-12T10:00:00-04:00", end: "2026-03-12T12:00:00-04:00" }));
  await act(async () => root!.render(<TimeGrid label="Team calendar" view="day" date="2026-03-12" timeZone="America/New_York" now="2026-03-12T08:00:00-04:00" events={events} />));
  const chip = await vi.waitUntil(() => host.querySelector<HTMLElement>('[data-slot="time-grid-more"]'));
  chip.scrollIntoView({ block: "center" });
  const target = hitArea(chip);
  expect(target.width).toBeGreaterThanOrEqual(44);
  expect(target.height).toBeGreaterThanOrEqual(44);
  const box = chip.getBoundingClientRect();
  expect(box.width).toBeGreaterThanOrEqual(44);
  for (const dy of [-21, 21]) expect(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2 + dy)?.closest("[data-slot=time-grid-more]")).toBe(chip);
  for (const dx of [-21, 21]) expect(document.elementFromPoint(box.left + box.width / 2 + dx, box.top + box.height / 2)?.closest("[data-slot=time-grid-more]")).toBe(chip);
  // The fold counted the wider strip: a day this wide shows one event beside the chip, not two.
  expect(host.querySelectorAll("[data-ouro-event-key]:not([data-slot=time-grid-more])")).toHaveLength(1);
  const event = host.querySelector<HTMLElement>("[data-ouro-event-key]:not([data-slot=time-grid-more])")!;
  const day = chip.closest<HTMLElement>("[data-ouro-time-grid-day]")!.getBoundingClientRect();
  expect(box.left - event.getBoundingClientRect().right).toBeGreaterThanOrEqual(day.right - box.right - 1);
});
