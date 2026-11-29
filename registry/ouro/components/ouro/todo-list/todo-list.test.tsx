import { type ReactNode } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { TodoList, type TodoItem } from "@/registry/ouro/components/ouro/todo-list/todo-list";
import { todoListAx } from "@/registry/ouro/components/ouro/todo-list/todo-list-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode, width = 480) {
  const host = document.createElement("div");
  host.style.width = `${width}px`;
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return {
    host,
    rerender: (next: ReactNode) => act(async () => root.render(next)),
    get list() {
      return host.querySelector<HTMLElement>('[data-ouro="todo-list"]');
    },
    parts(name: string) {
      return [...host.querySelectorAll<HTMLElement>(`[data-slot="todo-list-${name}"]`)];
    },
    get items() {
      return host.querySelector<HTMLElement>('[data-slot="todo-list-items"]');
    },
    /** Whether the steps show: the title button's own state. */
    get open() {
      return host.querySelector("button[aria-expanded]")!.getAttribute("aria-expanded") === "true";
    },
  };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

const said = () => warn.mock.calls.map((call: unknown[]) => String(call[0]));

const plan: TodoItem[] = [
  { id: "1", title: "Read the recipes", status: "done" },
  { id: "2", title: "Build the grocery list", status: "in_progress" },
  { id: "3", title: "Book the delivery", status: "pending" },
];
const allDone: TodoItem[] = plan.map((item) => ({ ...item, status: "done" }));

function shade(value: string) {
  const probe = document.createElement("span");
  probe.style.color = value;
  document.body.append(probe);
  mounted.push(probe);
  return getComputedStyle(probe).color;
}


describe("TodoList", () => {
  it("lists each step with its status under a line that counts the done ones", async () => {
    const view = await render(<TodoList items={plan} />);
    expect(view.parts("title")[0]!.textContent).toBe("Plan · 1 of 3");
    expect(view.items!.tagName).toBe("OL");
    expect(view.parts("item").map((item) => [item.dataset["status"], item.querySelector('[data-slot="todo-list-item-title"]')!.firstChild!.textContent])).toEqual([
      ["done", "Read the recipes"],
      ["in_progress", "Build the grocery list"],
      ["pending", "Book the delivery"],
    ]);
    await view.rerender(<TodoList items={plan} label="Steps" />);
    expect(view.parts("title")[0]!.textContent).toBe("Steps · 1 of 3");
    await view.rerender(<TodoList items={[]} />);
    expect(view.list).toBeNull();
    expect(view.host.childElementCount).toBe(0);
  });

  it("says each step's status in words and shows it by an icon", async () => {
    const view = await render(<TodoList items={plan} />);
    expect(page.getByRole("listitem").elements()).toHaveLength(3);
    expect(view.parts("item").map((item) => item.textContent)).toEqual(["Read the recipes, done", "Build the grocery list, doing now", "Book the delivery, to do"]);
    // The words are for a screen reader only.
    for (const label of view.parts("status-label")) expect(getComputedStyle(label).position).toBe("absolute");
    const [doneRow, nowRow, laterRow] = view.parts("item");
    // A tick, a spinner, an empty circle: each the one shape of its status.
    const doneIcon = doneRow!.querySelector<SVGElement>('[data-slot="todo-list-icon"]')!;
    expect([...doneIcon.children].map((child) => child.getAttribute("d") ?? child.tagName)).toEqual(["m3.5 8.5 3 3 6-7"]);
    expect(getComputedStyle(doneIcon).color).toBe(shade("var(--success)"));
    expect(nowRow!.querySelector('[data-ouro="spinner"]')).not.toBeNull();
    expect(nowRow!.querySelector('[data-slot="todo-list-icon"]')).toBeNull();
    const laterIcon = laterRow!.querySelector<SVGElement>('[data-slot="todo-list-icon"]')!;
    expect([...laterIcon.children].map((child) => child.tagName)).toEqual(["circle"]);
    expect(getComputedStyle(laterIcon).color).toBe(shade("var(--muted-foreground)"));
    // The step under way stands out; the others are muted, and a done one is struck through.
    const words = (row: HTMLElement) => row.querySelector<HTMLElement>('[data-slot="todo-list-item-title"]')!;
    expect(getComputedStyle(words(nowRow!)).color).toBe(shade("var(--foreground)"));
    expect(getComputedStyle(words(nowRow!)).fontWeight).toBe("500");
    expect(getComputedStyle(words(laterRow!)).color).toBe(shade("var(--muted-foreground)"));
    expect(getComputedStyle(words(doneRow!)).textDecorationLine).toBe("line-through");
    expect(getComputedStyle(words(laterRow!)).textDecorationLine).toBe("none");
  });

  it("is open while a step is left, folds once every step is done, and keeps the person's choice", async () => {
    const view = await render(<TodoList items={plan} />);
    expect(view.open).toBe(true);
    await view.rerender(<TodoList items={allDone} />);
    await expect.poll(() => view.open).toBe(false);
    expect(view.parts("title")[0]!.textContent).toBe("Plan · 3 of 3");
    // The person opens it again, and it stays open.
    const onOpenChange = vi.fn();
    await view.rerender(<TodoList items={allDone} onOpenChange={onOpenChange} />);
    await userEvent.click(page.getByRole("button", { name: "Plan · 3 of 3" }));
    expect(onOpenChange).toHaveBeenCalledWith(true);
    await expect.poll(() => view.open).toBe(true);
    // Closed by the person while steps are left, it stays closed.
    const closed = await render(<TodoList items={plan} />);
    await userEvent.click(page.getByRole("button", { name: "Plan · 1 of 3" }).nth(0));
    await expect.poll(() => closed.open).toBe(false);
    await closed.rerender(<TodoList items={[...plan, { id: "4", title: "Tell Ana", status: "pending" }]} />);
    expect(closed.open).toBe(false);
  });

  it("opens first with defaultOpen, and follows open when it is controlled", async () => {
    const view = await render(<TodoList items={allDone} defaultOpen />);
    expect(view.open).toBe(true);
    const controlled = await render(<TodoList items={plan} open={false} />);
    expect(controlled.open).toBe(false);
    await controlled.rerender(<TodoList items={allDone} open />);
    await expect.poll(() => controlled.open).toBe(true);
  });

  it("puts each icon on its step's first line, however many lines follow", async () => {
    const view = await render(
      <TodoList items={[{ id: "1", title: "Compare the three dinners' cooking times against Thursday's calendar and the oven's free slots", status: "pending" }]} />,
      240,
    );
    const icon = view.parts("icon")[0]!.getBoundingClientRect();
    const words = view.parts("item-title")[0]!;
    const box = words.getBoundingClientRect();
    const line = Number.parseFloat(getComputedStyle(words).lineHeight);
    expect(Math.abs(icon.top + icon.height / 2 - (box.top + line / 2))).toBeLessThanOrEqual(1.5);
    expect(box.height).toBeGreaterThan(line * 2);
  });

  it("declares the plan as a read and offers no action", () => {
    expect(todoListAx.reads.map((read) => [read.id, read.fields])).toEqual([["plan", ["id", "title", "status"]]]);
    expect(todoListAx.actions).toEqual([]);
    for (const entry of todoListAx.reads) expect(entry.summary).toMatch(/^[A-Z].{8,}\.$/);
  });

  it("says nothing in development with only its own props", async () => {
    await render(<TodoList items={plan} label="Steps" defaultOpen onOpenChange={() => {}} className="mt-2" />);
    expect(warn).not.toHaveBeenCalled();
  });

  it("renders in server HTML and hydrates without a mismatch", async () => {
    const node = <TodoList items={plan} />;
    const html = renderToString(node);
    expect(html).toContain('data-ouro="todo-list"');
    expect(html).toContain("Book the delivery");
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    mounted.push(host);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await act(async () => {
      roots.push(hydrateRoot(host, node));
    });
    expect(errors).not.toHaveBeenCalled();
  });

  it("shows an unknown status as to do and names the fix", async () => {
    const guesses = ["completed", "complete", "in-progress", "inProgress", "running", "active", "todo", "not-started", "blocked"];
    const fixes = ["done", "done", "in_progress", "in_progress", "in_progress", "in_progress", "pending", "pending", "pending"];
    for (const guess of guesses) {
      // @ts-expect-error none of these is a status.
      const view = await render(<TodoList items={[{ id: "1", title: "Read the recipes", status: guess }]} />);
      expect(view.parts("item")[0]!.dataset["status"]).toBe("pending");
    }
    expect(said()).toEqual(
      expect.arrayContaining(
        guesses.map((guess, index) => `[ouro-ui] TodoList: status "${guess}" is not a status; use "pending", "in_progress" or "done". Fix: { status: "${fixes[index]}" }.`),
      ),
    );
  });

  it("names the fix for a guessed prop in development", async () => {
    // @ts-expect-error todos is not a prop.
    await render(<TodoList items={plan} todos={plan} />);
    // @ts-expect-error tasks is not a prop.
    await render(<TodoList items={plan} tasks={plan} />);
    // @ts-expect-error title is not a prop.
    await render(<TodoList items={plan} title="Plan" />);
    expect(said()).toEqual(
      expect.arrayContaining([
        "[ouro-ui] TodoList: todos is not a prop; the steps are items. Fix: <TodoList items={[{ id, title, status }]}>.",
        "[ouro-ui] TodoList: tasks is not a prop; the steps are items. Fix: <TodoList items={[{ id, title, status }]}>.",
        '[ouro-ui] TodoList: title is not a prop; the title\'s word is label. Fix: <TodoList label="Plan">.',
      ]),
    );
  });

  it("names the fix for an appearance class, and leaves a layout class alone", async () => {
    await render(<TodoList items={plan} className="mt-2 bg-muted" />);
    expect(said().some((line: string) => line.startsWith("[ouro-ui] TodoList: ") && line.includes('remove "bg-muted"; TodoList sets its own look from the theme'))).toBe(true);
    expect(said().some((line: string) => line.includes("mt-2"))).toBe(false);
  });
});
