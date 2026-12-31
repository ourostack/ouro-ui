import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";
import guide from "@/docs/guides/composed-ui.md?raw";
import { applyTreeUpdate, carryRun, compileFluid, loadCatalog, patchFluid, pressFluid, renderFluid, resolveMessages, startRun, writeFluid, type ComposedNode, type FluidPress, type FluidProgram, type Json } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { vendored } from "../scripts/vendored.mjs";
import core from "./fixtures/a2ui/core.json";
import FirstCard from "./fixtures/a2ui/first-card";
import firstCard from "./fixtures/a2ui/first-card.tsx?raw";

// The A2UI module and its conformance cases are core's (ourostack/ouro-ui-core), vendored by scripts/core-bundle.mts
// and pinned in fixtures/a2ui/core.json. These tests prove the copies are the pinned bytes, and that web's copy resolves every
// case to what core says it must: the same check Apple's OuroA2UI runs, which is the web and Apple parity check.

const raw: Record<string, string> = {
  ...import.meta.glob("/registry/ouro/lib/ouro/{a2ui,app-host}-core.ts", { query: "?raw", import: "default", eager: true }),
  ...import.meta.glob("/test/fixtures/a2ui/app-host-reference.ts", { query: "?raw", import: "default", eager: true }),
  ...import.meta.glob("/test/fixtures/a2ui/**/*.json", { query: "?raw", import: "default", eager: true }),
  ...import.meta.glob("/registry/ouro/lib/ouro/ouro-{screen,composed}.mts", { query: "?raw", import: "default", eager: true }),
};

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const json = (path: string): unknown => JSON.parse(raw[`/${path}`]!);

describe("A2UI files vendored from core", () => {
  it("are byte for byte the files core.json pins, and every case core pinned is here", async () => {
    for (const [path, pin] of Object.entries(core.files)) {
      expect(raw[`/${path}`], `${path} is missing`).toBeTypeOf("string");
      expect(await sha256(raw[`/${path}`]!), `${path} differs from what ${core.coreTag}'s ${pin.from} vendors as. Fix: node scripts/core-bundle.mts --update ${core.coreTag}, never edit it.`).toBe(pin.sha256);
    }
    const cases = Object.keys(raw).filter((p) => p.startsWith("/test/fixtures/a2ui/cases/"));
    expect(cases.map((p) => p.slice(1)).sort()).toEqual(Object.keys(core.files).filter((p) => p.includes("/cases/")).sort());
    const updates = Object.keys(raw).filter((p) => p.startsWith("/test/fixtures/a2ui/updates/"));
    expect(updates.map((p) => p.slice(1)).sort()).toEqual(Object.keys(core.files).filter((p) => p.includes("/updates/")).sort());
    const fluid = Object.keys(raw).filter((p) => p.startsWith("/test/fixtures/a2ui/fluid/"));
    expect(fluid.map((p) => p.slice(1)).sort()).toEqual(Object.keys(core.files).filter((p) => p.includes("/fluid/")).sort());
    // Coverage, mutation testing and the docs leave out exactly the registry files pinned here (scripts/vendored.mjs).
    expect(vendored).toEqual(Object.keys(core.files).filter((p) => p.startsWith("registry/")));
  });
});

describe("A2UI conformance", () => {
  const cases = Object.keys(raw).filter((p) => p.startsWith("/test/fixtures/a2ui/cases/")).sort();

  it.each(cases)("%s resolves to its expect", (path) => {
    const c = json(path.slice(1)) as { catalog: string; messages: unknown[]; expect: unknown };
    expect(resolveMessages(json(`test/fixtures/a2ui/${c.catalog}`), c.messages)).toEqual(c.expect);
  });
});

describe("composed tree update conformance", () => {
  const cases = Object.keys(raw).filter((p) => p.startsWith("/test/fixtures/a2ui/updates/")).sort();

  it.each(cases)("%s gives its expect", (path) => {
    const c = json(path.slice(1)) as { catalog: string; tree: ComposedNode; data?: Json; update: unknown; expect: unknown };
    expect(applyTreeUpdate(loadCatalog(json(`test/fixtures/a2ui/${c.catalog}`)), c.tree, c.data, c.update)).toEqual(c.expect);
  });
});

describe("Ouro Fluid conformance", () => {
  const cases = Object.keys(raw).filter((p) => p.startsWith("/test/fixtures/a2ui/fluid/")).sort();

  // The replay core's scripts/fluid-conformance.mts runs: start a run, apply each script entry at its time, and read the
  // run, the tree, the surface's states, wakeAt, focus and anchor after it.
  it.each(cases)("%s gives its expect", (path) => {
    type Entry = { at: number; press?: FluidPress; write?: { pointer: string; value: Json }; patch?: unknown };
    const c = json(path.slice(1)) as { catalog: string; data: Json; program: FluidProgram; script: Entry[]; expect: unknown };
    const cat = loadCatalog(json(`test/fixtures/a2ui/${c.catalog}`));
    const lowered = compileFluid(cat, c.program);
    if ("problems" in lowered) return void expect({ problems: lowered.problems }).toEqual(c.expect);
    let f = lowered.fluid;
    let program = c.program;
    let run = startRun(f);
    const got = c.script.map((entry) => {
      let problems: unknown;
      let moved = {};
      if (entry.press) {
        const r = pressFluid(f, c.data, run, entry.press, entry.at);
        if ("problems" in r) problems = r.problems;
        else ({ run, ...moved } = r);
      } else if (entry.write) {
        const r = writeFluid(f, run, entry.write.pointer, entry.write.value);
        if ("problems" in r) problems = r.problems;
        else run = r.run;
      } else if (entry.patch !== undefined) {
        const p = patchFluid(program, entry.patch);
        const next = "problems" in p ? p : compileFluid(cat, p.program);
        if ("problems" in next) problems = next.problems;
        else {
          program = (p as { program: FluidProgram }).program;
          f = next.fluid;
          run = carryRun(f, run);
        }
      }
      const shown = renderFluid(f, c.data, run, entry.at);
      if ("problems" in shown) return { ...(problems ? { problems } : {}), run, renderProblems: shown.problems };
      return { ...(problems ? { problems } : {}), run, tree: shown.tree, surface: shown.data["@"], ...(shown.wakeAt === undefined ? {} : { wakeAt: shown.wakeAt }), ...moved };
    });
    expect(got).toEqual(c.expect);
  });
});

describe("A2UI catalog accessible names", () => {
  it("refuses a catalog whose action or field label breaks Ouro HX's accessible-name rule", () => {
    const recipe = json("test/fixtures/a2ui/recipe.catalog.json") as {
      metadata: { extensions: { bot_ouroboros_hx: { actions: Record<string, { label: string; input?: Record<string, { label: string }> }> } } };
    };
    const badAction = structuredClone(recipe);
    badAction.metadata.extensions.bot_ouroboros_hx.actions["share_recipe"]!.label = "×";
    expect(() => loadCatalog(badAction)).toThrow(/share_recipe's label holds no letter or number/);

    const badField = structuredClone(recipe);
    badField.metadata.extensions.bot_ouroboros_hx.actions["share_recipe"]!.input!["with"]!.label = "Recipient 9fceb02";
    expect(() => loadCatalog(badField)).toThrow(/share_recipe's input with's label holds a hex id/);
  });
});

// scripts/install-test.sh also builds first-card.tsx in a Next.js app, as a page and from a server page.
describe("the Composed UI guide's first A2UI card", () => {
  it("is the code this test runs, with an app's import paths", () => {
    expect(guide).toContain(`\`\`\`tsx\n${firstCard.replaceAll("@/registry/ouro/", "@/")}\`\`\`\n`);
  });

  it("draws the card and sends the pressed button's action with its input", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    onTestFinished(async () => {
      await act(async () => root.unmount());
      host.remove();
    });
    await act(async () => root.render(createElement(FirstCard)));
    await expect.element(page.getByRole("heading", { level: 2, name: "Lemon orzo" })).toBeVisible();
    await expect.element(page.getByText("Ready in 25 minutes.")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Save recipe" }));
    await expect.element(page.getByText('save_recipe: {"recipe":"rcp_lemon_orzo"}')).toBeVisible();
  });
});
