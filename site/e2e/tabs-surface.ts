import { readFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";

// A surface shaped like a CIT one, for the tabs latency spec: six tabs whose panels are each a long list of rows (a status
// badge, a line of text and an action), as a customer's page has its meetings, notes and follow-ups. It is a production
// build of its own (scripts/pattern-size.mjs's buildApp: React, Tailwind v4 with ouro-base and the Ouro theme, the
// registry's Tabs), served to the page from memory at ORIGIN, so it needs no server of its own and both browsers load it.

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const ORIGIN = "http://tabs.test/";
export const TABS = ["Overview", "Customers", "Meetings", "Notes", "Actions", "Sources"] as const;
export const ROWS = 120;

const ENTRY = `import { createRoot } from "react-dom/client";
import "./index.css";
import { Badge } from "@/registry/ouro/components/ouro/badge/badge";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Tabs } from "@/registry/ouro/components/ouro/tabs/tabs";
import { Text } from "@/registry/ouro/components/ouro/text/text";

const names = ${JSON.stringify(TABS)};
const panel = (tab: string) => (
  <div className="flex flex-col gap-2 py-4">
    {Array.from({ length: ${ROWS} }, (_, row) => (
      <div key={row} className="flex items-center gap-3">
        <Badge tone={row % 3 ? "success" : "warning"}>{row % 3 ? "Open" : "Waiting"}</Badge>
        <Text>{tab} {row + 1}: the follow-up from the last call, and who owns the next step</Text>
        <Button size="sm" variant="outline">View</Button>
      </div>
    ))}
  </div>
);

createRoot(document.getElementById("root")!).render(
  <div className="mx-auto max-w-3xl p-4">
    <Tabs label="Customer" items={names.map((name) => ({ value: name, label: name, content: panel(name) }))} />
  </div>,
);
`;

/** Builds the surface and returns its files, by path from the app's root. */
export async function buildSurface(): Promise<Map<string, Buffer>> {
  // @ts-expect-error the script is plain JavaScript with no declaration file
  const { buildApp } = (await import("../../scripts/pattern-size.mjs")) as { buildApp: (options: { dir: string; entry: string; sources: string[]; files: Map<string, string> }) => Promise<unknown> };
  const dir = join(repo, "node_modules/.cache/tabs-surface");
  await buildApp({ dir, entry: ENTRY, sources: ["registry/ouro"], files: new Map() });
  const files = new Map<string, Buffer>();
  const { readdirSync } = await import("node:fs");
  const walk = (folder: string, prefix: string): void => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(folder, entry.name), `${prefix}${entry.name}/`);
      else files.set(`${prefix}${entry.name}`, readFileSync(join(folder, entry.name)));
    }
  };
  walk(join(dir, "dist"), "");
  return files;
}

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };

/** Serves the built surface at ORIGIN, from memory. */
export async function serveSurface(page: Page, files: Map<string, Buffer>): Promise<void> {
  await page.route(`${ORIGIN}**`, async (route) => {
    const path = new URL(route.request().url()).pathname.slice(1) || "index.html";
    const body = files.get(path);
    if (!body) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ status: 200, body, contentType: TYPES[extname(path)] ?? "application/octet-stream" });
  });
}

/** One switch, in ms from the input: to the frame that draws the new panel, and to the frame after which it is fully opaque. */
export interface Switch {
  first: number;
  settled: number;
}

/** Starts watching the page: on each input, the frames until the selected panel is drawn and fully opaque. */
export async function watchSwitches(page: Page): Promise<void> {
  await page.evaluate(() => {
    type Frames = { down: number; frames: Array<{ t: number; present: boolean; opacity: number }>; first: number; settled: number; done: boolean; seen: number };
    const state: Frames = { down: 0, frames: [], first: -1, settled: -1, done: true, seen: 0 };
    (window as unknown as { __switch: Frames }).__switch = state;
    const selected = (): HTMLElement | undefined => {
      const tab = document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      return tab ? [...document.querySelectorAll<HTMLElement>('[role="tabpanel"]')].find((panel) => panel.getAttribute("aria-labelledby") === tab.id) : undefined;
    };
    const frame = (t: number): void => {
      const panel = selected();
      const opacity = panel ? Number(getComputedStyle(panel).opacity) : 0;
      state.frames.push({ t, present: !!panel, opacity });
      // rAF runs before its frame is drawn, so the frame after the one that saw the panel is the one that drew it.
      const seen = state.frames.findIndex((entry) => entry.present);
      const solid = state.frames.findIndex((entry) => entry.present && entry.opacity >= 0.99);
      if (state.first < 0 && seen >= 0 && state.frames.length > seen + 1) state.first = state.frames[seen + 1]!.t - state.down;
      if (state.settled < 0 && solid >= 0 && state.frames.length > solid + 1) state.settled = state.frames[solid + 1]!.t - state.down;
      if (state.settled >= 0 || state.frames.length > 90) state.done = true;
      else requestAnimationFrame(frame);
    };
    const begin = (event: Event): void => {
      // Only a tab's own press or key starts a switch.
      if (!(event.target as HTMLElement).closest?.('[role="tablist"]')) return;
      Object.assign(state, { down: event.timeStamp, frames: [], first: -1, settled: -1, done: false });
      requestAnimationFrame(frame);
    };
    addEventListener("pointerdown", begin, true);
    addEventListener("keydown", (event) => {
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") begin(event);
    }, true);
  });
}

/** Waits for the switch in progress to end and returns it. */
export async function readSwitch(page: Page): Promise<Switch> {
  await page.waitForFunction(() => (window as unknown as { __switch: { done: boolean; down: number } }).__switch.done && (window as unknown as { __switch: { down: number } }).__switch.down > 0);
  const { first, settled } = await page.evaluate(() => (window as unknown as { __switch: Switch }).__switch);
  return { first, settled };
}
