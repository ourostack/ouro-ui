import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { OuroScreen } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, screenEventProblems, screenTreeProblems, type ComposedNode, type ScreenEventMessage, type ScreenPart, type TreeProblem } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import spec from "./fixtures/hx-components/toast.spec.json";
import source from "./fixtures/a2ui/screen/screens.cases.json?raw";

const cases = JSON.parse(source) as {
  parts: Record<string, ScreenPart>;
  screens: Record<string, ComposedNode>;
  trees: { why: string; tree: ComposedNode; problems: TreeProblem[] }[];
  events: { why: string; screen: string; drawn?: string; event: ScreenEventMessage; problems: TreeProblem[] }[];
};
const catalog = screenCatalog(cases.parts);
let root: Root | undefined;
let host: HTMLElement;
let focusTarget: HTMLInputElement | undefined;
const currentToast = () => document.querySelector<HTMLElement>('[data-ouro="toast"]:not([data-ending-style])');
const advance = (ms: number) => act(async () => {
  const active = document.activeElement;
  const focused = active instanceof HTMLElement && active !== document.body ? active : focusTarget;
  if (!focused) throw new Error("Mount the toast fixture before advancing its clock.");
  // Run Base UI's zero-delay focus resume before the held elapsed time.
  focused.blur();
  focused.focus({ preventScroll: true });
  vi.advanceTimersByTime(ms);
});
const node = (id: string, component: string, props: ComposedNode["props"], children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });

async function mount(initial: ComposedNode) {
  focusTarget = document.body.appendChild(document.createElement("input"));
  focusTarget.setAttribute("data-test-harness", "");
  focusTarget.setAttribute("aria-label", "Focus the test window");
  focusTarget.tabIndex = -1;
  Object.assign(focusTarget.style, { position: "fixed", top: "0", left: "0", width: "8px", height: "8px" });
  // A bare corner click does not reliably activate WebKit's window.
  await userEvent.click(focusTarget);
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  let newest = initial;
  const heard: ScreenEventMessage[] = [];
  const render = async (tree: ComposedNode) => {
    newest = tree;
    await act(async () => root!.render(<OuroScreen catalog={catalog} tree={tree} onEvent={(message) => { heard.push(message); return newest; }} onProblems={(found) => { throw new Error(JSON.stringify(found)); }} />));
  };
  await render(initial);
  await advance(150);
  await expect.poll(() => {
    document.getAnimations().forEach((animation) => animation.finish());
    return document.querySelector('[data-ouro="toaster"]')?.getAttribute("data-edge");
  }).toBe("bottom");
  return { render, heard };
}

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  host?.remove();
  focusTarget?.remove();
  focusTarget = undefined;
  document.documentElement.classList.remove("dark");
  vi.useRealTimers();
});

describe("OuroScreen Toast core replay", () => {
  for (const appearance of ["light", "dark"]) {
    for (const sample of spec.cases) {
      it(`${sample.id} in ${appearance} replays the released name, buttons and duration`, async () => {
        document.documentElement.classList.toggle("dark", appearance === "dark");
        const tree = node("recipes", "Screen.Page", { title: "Recipes" }, [
          node("like", "Screen.Button", { label: "Like" }),
          node("gone", "Screen.Toast", sample.props),
        ]);
        const { heard, render } = await mount(tree);
        if (!("actionLabel" in sample.props)) {
          await advance(5000);
          expect(currentToast(), `windowFocused=${document.hasFocus()} active=${document.activeElement?.tagName} hovered=${currentToast()?.matches(":hover")} events=${JSON.stringify(heard)}`).toBeNull();
          expect(heard).toEqual([{ id: "gone", event: "close" }]);
          await render({ ...tree, children: tree.children.slice(0, 1) });
          await render(tree);
        } else {
          await advance(60000);
          expect(currentToast()).not.toBeNull();
        }
        const group = page.getByRole("group", { name: sample.agent.name, exact: true }).element() as HTMLElement;
        expect(group.tabIndex).toBe(-1);
        expect(group.closest('[data-ouro="toaster"]')!.parentElement!.closest('[data-ouro="ouro-screen"]')).toBeNull();
        for (const child of sample.agent.children.filter((child) => child.role === "text")) expect(group.textContent).toContain(child.name);
        for (const child of sample.agent.children.filter((child) => child.role === "button")) {
          expect(page.getByRole("button", { name: child.name, exact: true }).elements()).toHaveLength(1);
        }
        page.getByRole("button", { name: "Like", exact: true }).element().focus();
        for (const stop of sample.focusOrder) {
          await pressTab();
          expect(document.activeElement).toBe(page.getByRole("button", { name: stop.name, exact: true }).element());
        }
        page.getByRole("button", { name: "Like", exact: true }).element().focus();
        if ("actionLabel" in sample.props) {
          await userEvent.click(page.getByRole("button", { name: sample.props.actionLabel, exact: true }));
          expect(heard.filter((message) => message.id === "gone")).toEqual([{ id: "gone", event: "action" }]);
        }
      });
    }
  }

  for (const sample of cases.trees.filter((sample) => JSON.stringify(sample.tree).includes("Screen.Toast"))) {
    it(`native toast tree: ${sample.why}`, () => {
      expect(screenTreeProblems(catalog, sample.tree)).toEqual(sample.problems);
    });
  }

  for (const sample of cases.events.filter((sample) => sample.why.toLowerCase().includes("toast"))) {
    it(`native toast event validation: ${sample.why}`, () => {
      expect(screenEventProblems(catalog, cases.screens[sample.screen]!, sample.event, cases.screens[sample.drawn ?? sample.screen]!)).toEqual(sample.problems);
    });
  }

  for (const sample of cases.events.filter((sample) => sample.problems.length === 0 && sample.event.id === "gone" && !sample.screen.includes("sheet"))) {
    it(`native toast real control: ${sample.why}`, async () => {
      const { heard, render } = await mount(cases.screens[sample.drawn ?? sample.screen]!);
      if (sample.drawn) await render(cases.screens[sample.screen]!);
      if (sample.event.event === "action") {
        await userEvent.click(page.getByRole("button", { name: "Undo", exact: true }));
      } else {
        await advance(5000);
      }
      expect(heard).toEqual([sample.event]);
    });
  }

  it("omits a toast with a cached tab page and starts a fresh showing when it returns", async () => {
    const { render, heard } = await mount(cases.screens["tabs with a toast on the page that is showing"]!);
    const first = currentToast()!;
    const id = first.dataset.ouroToastId;
    await render(cases.screens["tabs with that toast moved to the other page"]!);
    expect(currentToast()).toBe(first);
    await render(cases.screens["tabs with that toast left out"]!);
    expect(currentToast()).toBeNull();
    expect(heard).toEqual([]);
    await render(cases.screens["tabs with a toast on the page that is showing"]!);
    expect(currentToast()!.dataset.ouroToastId).toBe(id);
    await userEvent.click(page.getByRole("button", { name: "Undo", exact: true }));
    expect(heard).toEqual([{ id: "gone", event: "action" }]);
  });

  it("keeps the native confirmation clear of its window-global toast at a phone width", async () => {
    const size = [innerWidth, innerHeight] as const;
    try {
      await page.viewport(390, 844);
      const { heard } = await mount(cases.screens["a page with an undo toast under a question"]!);
      const question = page.getByRole("alertdialog", { name: "Delete recipe?", exact: true });
      await expect.element(question).toBeVisible();
      await expect.poll(() => {
        document.getAnimations().forEach((animation) => animation.finish());
        const notice = currentToast()!.getBoundingClientRect();
        const dialog = question.element().getBoundingClientRect();
        return notice.bottom <= dialog.top || notice.top >= dialog.bottom || notice.right <= dialog.left || notice.left >= dialog.right;
      }).toBe(true);
      await userEvent.click(page.getByRole("button", { name: "Undo", exact: true }));
      expect(heard).toEqual([{ id: "gone", event: "action" }]);
      await expect.element(question).toBeVisible();
    } finally {
      await page.viewport(...size);
    }
  });
});
