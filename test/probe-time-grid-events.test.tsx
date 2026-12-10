import { composeStories } from "@storybook/react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { TimeGridEvent } from "@/registry/ouro/components/ouro/time-grid/time-grid";
import * as stories from "@/registry/ouro/components/ouro/time-grid/time-grid.stories";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Probe only (lane-wip, #5712): how many events TimeGrid draws for the same input, on main and on the commit before #5558.
// Each case fails on purpose with its counts, so the log carries them.

const { BackgroundEvents, WorkWeek, Playground } = composeStories(stories);
let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  await page.viewport(1280, 800);
});

const at = (day: number, time: string) => `2026-03-${String(day).padStart(2, "0")}T${time}:00-04:00`;
// The stories' full week, copied from time-grid.stories.tsx.
const week: TimeGridEvent[] = [
  { id: "offsite", title: "Team offsite", start: "2026-03-10", end: "2026-03-11", tone: "success", description: "Harbour Hall" },
  { id: "holiday", title: "Office closed", start: "2026-03-13", tone: "secondary" },
  { id: "standup-9", title: "Standup", start: at(9, "09:30"), end: at(9, "09:45") },
  { id: "plan", title: "Sprint planning", start: at(9, "10:00"), end: at(9, "11:30"), description: "Room 4" },
  { id: "lunch-9", title: "Lunch with Maya", start: at(9, "12:00"), end: at(9, "13:00"), status: "free", tone: "secondary" },
  { id: "standup-10", title: "Standup", start: at(10, "09:30"), end: at(10, "09:45") },
  { id: "interview", title: "Interview: front-end engineer", start: at(10, "14:00"), end: at(10, "15:00"), tone: "warning", description: "Video call" },
  { id: "standup-11", title: "Standup", start: at(11, "09:30"), end: at(11, "09:45") },
  { id: "design", title: "Design review: onboarding flow", start: at(11, "11:00"), end: at(11, "12:00"), description: "Room 2" },
  { id: "pairing", title: "Pairing with Jo", start: at(11, "11:30"), end: at(11, "13:00"), status: "tentative" },
  { id: "budget", title: "Budget check-in", start: at(11, "12:00"), end: at(11, "12:30"), tone: "destructive" },
  { id: "standup-12", title: "Standup", start: at(12, "09:30"), end: at(12, "09:45") },
  { id: "forum", title: "Architecture forum", start: at(12, "10:00"), end: at(12, "11:00"), status: "unanswered", description: "Main auditorium" },
  { id: "focus", title: "Focus time", start: at(12, "10:30"), end: at(12, "12:00"), tone: "secondary" },
  { id: "launch", title: "Launch rehearsal", start: at(12, "13:00"), end: at(12, "14:30"), tone: "success", description: "Room 4" },
  { id: "retro", title: "Retro", start: at(12, "15:00"), end: at(12, "16:00"), status: "cancelled" },
  { id: "late", title: "Call with the Sydney office", start: at(12, "18:30"), end: at(12, "19:15"), status: "tentative" },
  { id: "demo", title: "Demo day", start: at(13, "13:00"), end: at(13, "15:00"), tone: "success" },
];

const frames = async (count: number) => {
  for (let index = 0; index < count; index++) await new Promise((done) => requestAnimationFrame(done));
};
const count = (part: string) => document.querySelectorAll(`[data-ouro-control="time-grid"][data-ouro-part="${part}"]`).length;
const drawn = (part: string) => [...document.querySelectorAll<HTMLElement>(`[data-ouro-control="time-grid"][data-ouro-part="${part}"]`)].filter((element) => {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== "hidden";
}).length;
async function counts(element: Parameters<Root["render"]>[0], width: number, height: number) {
  await page.viewport(width, height);
  host = document.body.appendChild(document.createElement("div"));
  host.style.padding = "16px";
  root = createRoot(host);
  await act(async () => root!.render(element));
  await frames(30);
  const read = () => `event ${count("event")} (drawn ${drawn("event")}), more ${count("more")}, stack ${count("stack")}`;
  const first = read();
  await frames(30);
  return `${first}; 30 frames later: ${read()}`;
}

describe.each([[900, 700], [1280, 800]])("TimeGrid events at %ix%i", (width, height) => {
  it("BackgroundEvents story as written", async () => {
    expect(await counts(<BackgroundEvents />, width, height)).toBe("");
  });
  it("BackgroundEvents story with the full week", async () => {
    expect(await counts(<BackgroundEvents events={week} />, width, height)).toBe("");
  });
  it("WorkWeek story (the full week)", async () => {
    expect(await counts(<WorkWeek />, width, height)).toBe("");
  });
  it("Playground story (the full week, week view)", async () => {
    expect(await counts(<Playground />, width, height)).toBe("");
  });
});
