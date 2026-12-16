import { afterAll, afterEach, beforeAll, expect, it, inject } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import "./probe/probe.ts";
import { addMeasureCounts, measureCounts, type MeasureCounts } from "./layout-sweep-record.ts";
import { cleanupStories, closeOverlay, openOverlay, openPopup, overlayOpeners, renderStoryPage, setScheme, settle, stories } from "../test/stories.tsx";
import { collectControls } from "../test/controls.ts";
import { parkPointer } from "../test/story-axe.ts";

// Run with: corepack pnpm exec vitest run --config feel/layout-sweep.config.ts
// OURO_FEEL_STORY selects an exact Component/Story or a Component; OURO_FEEL_LAYOUT_OUT
// selects a new report file (absolute or relative). OURO_FEEL_CHROMIUM_PATH optionally selects a
// system Chromium. OURO_FEEL_BROWSER=webkit runs the sweep in WebKit (the default is Chromium). The JSONL report is written as each phase ends.
declare module "vitest" {
  interface ProvidedContext {
    feelStory: string | null;
  }
}
declare module "vitest/browser" {
  interface BrowserCommands {
    beginFeelLayout(record: string): Promise<void>;
    recordFeelLayout(record: string): Promise<void>;
  }
}

const selected = inject("feelStory");
const subjects = stories.filter(({ id }) => !selected || id === selected || id.split("/")[0] === selected);
const sizes = [[1280, 800], [390, 844]] as const;
const schemes = ["light", "dark"] as const;

const save = (record: unknown) => commands.recordFeelLayout(JSON.stringify(record));
const errorText = (error: unknown) => error instanceof Error ? error.stack ?? error.message : String(error);
const draggableSeparators = () => [...document.querySelectorAll<HTMLElement>('[role="separator"][tabindex], [role="separator"][aria-valuenow]')]
  .filter((element) => {
    const rect = element.getBoundingClientRect();
    return !element.matches('[aria-disabled="true"], [data-disabled]') &&
      element.checkVisibility({ visibilityProperty: true }) && rect.width > 0 && rect.height > 0 &&
      rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight;
  });
let completed = 0;
let totalProblems = 0;
let reportStarted = false;
let totalErrors = 0;
const unmeasuredScenarios = 0;
let notApplicableScenarios = 0;
const totals: MeasureCounts = {};

beforeAll(async () => {
  await commands.beginFeelLayout(JSON.stringify({
    type: "run", started: new Date().toISOString(), browser: navigator.userAgent,
    selected, stories: subjects.map(({ id }) => id), sizes, schemes,
    limitations: [
      "When no primary controls are declared, cross-width comparisons use all story controls as candidates, not as declared primary controls; responsive replacements may be unmeasured.",
      "Only visible, focusable or value-bearing separators are attempted as drag handles.",
      "Only the overlay openers found by test/stories.tsx are exercised.",
      "Stress input uses the first visible editable text field, not every field or a generated dataset.",
    ],
  }));
  reportStarted = true;
  expect(subjects.length, `No story matched ${selected}`).toBeGreaterThan(0);
});

afterEach(async ({ task }) => {
  try {
    await cleanupStories();
    await parkPointer();
  } catch (error) {
    totalErrors++;
    totalProblems++;
    if (reportStarted) await save({ type: "error", story: task.name, phase: "afterEach cleanup", error: errorText(error) });
    throw error;
  }
});

afterAll(async () => {
  if (reportStarted) await save({
    type: "run-end", selected: subjects.length, completed, problems: totalProblems, errors: totalErrors,
    unmeasuredScenarios, notApplicableScenarios, measures: totals,
    verdict: completed !== subjects.length || totalErrors || unmeasuredScenarios || Object.values(totals).some((count) => count.unmeasured)
      ? "incomplete" : totalProblems ? "findings" : "clean",
  });
});

it.each(subjects)("$id layout observations", async ({ id, Story, parameters }) => {
  let problems = 0;
  let phase = "setup";
  let width = 0;
  let scheme: "light" | "dark" = "light";
  const counts: MeasureCounts = {};
  const observe = async (
    result: ReturnType<NonNullable<typeof window.ouroFeel>["inspect"]>,
    extra: object,
    options: { drag?: boolean; crossWidth?: boolean } = {},
  ) => {
    const notApplicable: Record<string, string> = {};
    if (!options.drag) notApplicable.stuckSeparatorHover = "this observation does not follow a separator drag";
    if (!options.crossWidth) {
      notApplicable.disappearedPrimaryControls = "this observation is not a cross-width comparison";
      if ("disappearedCandidateControls" in result.measures || "disappearedCandidateControls" in result.unmeasured) {
        notApplicable.disappearedCandidateControls = "this observation is not a cross-width comparison";
      }
    }
    await save({ type: "observation", story: id, width, scheme, phase, ...extra, ...result, notApplicable });
    const measured = measureCounts(result, notApplicable);
    addMeasureCounts(counts, measured);
    problems += Object.values(measured).reduce((sum, item) => sum + item.findings, 0);
  };
  const recordError = async (error: unknown) => {
    problems++;
    totalErrors++;
    await save({ type: "error", story: id, width, scheme, phase, error: errorText(error) });
  };
  const errors: string[] = [];
  const originalError = console.error;
  const originalWarn = console.warn;
  console.error = (...args) => { errors.push(`console.error: ${args.map(errorText).join(" ")}`); originalError.apply(console, args); };
  console.warn = (...args) => { errors.push(`console.warn: ${args.map(errorText).join(" ")}`); originalWarn.apply(console, args); };
  const onError = (event: ErrorEvent) => errors.push(`window error: ${event.error ? errorText(event.error) : event.message}`);
  const onRejection = (event: PromiseRejectionEvent) => errors.push(`unhandled rejection: ${errorText(event.reason)}`);
  addEventListener("error", onError);
  addEventListener("unhandledrejection", onRejection);
  try {
    for (scheme of schemes) {
      let previous: ReturnType<NonNullable<typeof window.ouroFeel>["inspect"]> | undefined;
      try {
        await page.viewport(...sizes[0]);
        await parkPointer();
        setScheme(scheme);
        const host = await renderStoryPage(Story);
        if (parameters.layout !== "fullscreen") host.parentElement!.style.padding = "1rem";
        const declaredPrimary = Boolean(document.querySelector("[data-ouro-feel-primary]"));
        for (const [w, height] of sizes) {
          width = w;
          phase = "closed";
          try {
            await page.viewport(width, height);
            await settle();
            if (!declaredPrimary) for (const control of collectControls()) control.setAttribute("data-ouro-feel-primary", "");
            const result = window.ouroFeel!.inspect(previous ? { previous } : undefined);
            const reported = declaredPrimary ? result : {
              ...result,
              measures: Object.fromEntries(Object.entries(result.measures).map(([name, value]) => [name === "disappearedPrimaryControls" ? "disappearedCandidateControls" : name, value])),
              unmeasured: {
                ...Object.fromEntries(Object.entries(result.unmeasured).map(([name, reason]) => [name === "disappearedPrimaryControls" ? "disappearedCandidateControls" : name, reason])),
                disappearedPrimaryControls: "no primary controls were declared; candidates are reported separately",
              },
              details: result.details.map((detail) => detail.measure === "disappearedPrimaryControls" ? { ...detail, measure: "disappearedCandidateControls" } : detail),
              primaryDetails: result.primaryDetails.map((detail) => ({ ...detail, measure: "disappearedCandidateControls" })),
            };
            await observe(reported, { height, initiallyOpen: Boolean(openPopup()), controlSelection: declaredPrimary ? "declared primary" : "story control candidates" }, { crossWidth: Boolean(previous) });
            previous = result;
          } catch (error) {
            previous = undefined;
            await recordError(error);
          }
        }
      } catch (error) {
        await recordError(error);
      } finally {
        try {
          await cleanupStories();
          await parkPointer();
        } catch (error) {
          phase = "cleanup";
          await recordError(error);
        }
      }
      for (const [w, height] of sizes) {
        width = w;
        phase = "finding separator handles";
        let count = 0;
        try {
          await page.viewport(width, height);
          setScheme(scheme);
          const host = await renderStoryPage(Story);
          if (parameters.layout !== "fullscreen") host.parentElement!.style.padding = "1rem";
          await settle();
          count = draggableSeparators().length;
          await save({ type: "separators", story: id, width, height, scheme, count });
        } catch (error) {
          await recordError(error);
        } finally {
          try { await cleanupStories(); await parkPointer(); } catch (error) { await recordError(error); }
        }
        for (let index = 0; index < count; index++) {
          phase = `separator ${index + 1} drag`;
          try {
            setScheme(scheme);
            const host = await renderStoryPage(Story);
            if (parameters.layout !== "fullscreen") host.parentElement!.style.padding = "1rem";
            await settle();
            await parkPointer();
            await settle();
            const separator = draggableSeparators()[index];
            if (!separator) throw new Error(`Separator ${index + 1} disappeared after remount`);
            const before = window.ouroFeel!.inspect();
            const rect = separator.getBoundingClientRect();
            const x = rect.left + rect.width / 2;
            const y = rect.top + rect.height / 2;
            const horizontal = separator.getAttribute("aria-orientation") === "horizontal";
            const to: [number, number] = horizontal ? [x, Math.min(height - 1, y + 30)] : [Math.min(width - 1, x + 30), y];
            let pressed = false;
            separator.addEventListener("pointerdown", () => { pressed = true; }, { once: true });
            await commands.drag({ from: [x, y], to, steps: 4, durationMs: 120 });
            if (!pressed) throw new Error("The separator did not receive the drag's pointerdown");
            await parkPointer();
            await settle();
            await observe(window.ouroFeel!.inspect({ previous: before, dragged: true, pointer: { x: -1, y: -1 } }), { height }, { drag: true });
          } catch (error) {
            await recordError(error);
          } finally {
            try { await cleanupStories(); await parkPointer(); } catch (error) { await recordError(error); }
          }
        }
      }
      for (const [w, height] of sizes) {
        width = w;
        phase = "finding overlay openers";
        let count = 0;
        try {
          await page.viewport(width, height);
          setScheme(scheme);
          const host = await renderStoryPage(Story);
          if (parameters.layout !== "fullscreen") host.parentElement!.style.padding = "1rem";
          await settle();
          count = overlayOpeners(id, host, parameters).length;
          await save({ type: "openers", story: id, width, height, scheme, count, initiallyOpen: Boolean(openPopup()) });
        } catch (error) {
          await recordError(error);
        } finally {
          try { await cleanupStories(); await parkPointer(); } catch (error) { await recordError(error); }
        }
        for (let index = 0; index < count; index++) {
          phase = `overlay ${index + 1} setup`;
          try {
            setScheme(scheme);
            const host = await renderStoryPage(Story);
            if (parameters.layout !== "fullscreen") host.parentElement!.style.padding = "1rem";
            await settle();
            const opener = overlayOpeners(id, host, parameters)[index];
            if (!opener) throw new Error(`Overlay opener ${index + 1} disappeared after remount`);
            phase = `overlay ${index + 1}: ${opener.name}`;
            await openOverlay(opener);
            await observe(window.ouroFeel!.inspect(), { height });
            await closeOverlay();
          } catch (error) {
            await recordError(error);
          } finally {
            try { await cleanupStories(); await parkPointer(); } catch (error) { await recordError(error); }
          }
        }
      }
      for (const [w, height] of sizes) {
        width = w;
        phase = "stress setup";
        try {
          await page.viewport(width, height);
          setScheme(scheme);
          const host = await renderStoryPage(Story);
          if (parameters.layout !== "fullscreen") host.parentElement!.style.padding = "1rem";
          await settle();
          const input = [...host.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
            'textarea, input:not([type]), input[type="text"], input[type="search"], input[type="email"], input[type="tel"], input[type="url"], input[type="password"]',
          )].find((item) => !item.disabled && !item.readOnly && item.checkVisibility({ visibilityProperty: true }) && item.getBoundingClientRect().width > 0);
          if (!input) {
            notApplicableScenarios++;
            await save({ type: "not-applicable", story: id, width, height, scheme, phase: "stress input", reason: "No visible editable text input or textarea." });
            continue;
          }
          for (const [name, value] of [
            ["empty", ""],
            ["long input", "overflow ".repeat(64)],
            ["no-match input", "ouro-feel-no-matching-result-839271"],
          ] as const) {
            phase = name;
            await userEvent.fill(input, value);
            await settle();
            const result = window.ouroFeel!.inspect();
            await observe(result, { height, inputTag: input.tagName.toLowerCase(), requestedLength: value.length, actualLength: input.value.length });
          }
        } catch (error) {
          await recordError(error);
        } finally {
          try {
            await cleanupStories();
            await parkPointer();
          } catch (error) {
            phase = "stress cleanup";
            await recordError(error);
          }
        }
      }
    }
  } finally {
    removeEventListener("error", onError);
    removeEventListener("unhandledrejection", onRejection);
    console.error = originalError;
    console.warn = originalWarn;
    for (const error of errors) await recordError(error);
    addMeasureCounts(totals, counts);
    await save({ type: "story-end", story: id, problems, measures: counts });
    completed++;
    totalProblems += problems;
  }
  expect(problems, `${id}: findings or errors were retained in the JSONL report`).toBe(0);
}, 180_000);
