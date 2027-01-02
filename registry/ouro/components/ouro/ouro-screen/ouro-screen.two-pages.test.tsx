import { useState } from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Checkbox } from "@/registry/ouro/components/ouro/checkbox/checkbox";
import { OuroScreen, type OuroScreenPartProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const catalog = screenCatalog({
  "App.Editor": { description: "A draft and a choice.", props: { label: { description: "The draft's name.", type: { kind: "string" } } } },
});
const hosts: HTMLElement[] = [];
const roots: Root[] = [];

function Editor({ node: { props } }: OuroScreenPartProps) {
  const [text, setText] = useState("");
  const [checked, setChecked] = useState(false);
  return <>
    <TextField label={props.label as string} value={text} onValueChange={setText} />
    <Checkbox label={`Keep ${props.label}`} checked={checked} onCheckedChange={setChecked} />
    {createPortal(<button data-test-harness="">{`Outside ${props.label}`}</button>, document.body)}
    <div style={{ height: 1400 }}>End of draft</div>
  </>;
}

function both(main = "first", top?: string): ComposedNode {
  return node("both", "Screen.TwoPages", { main, ...(top && { top }) }, [
    node("first", "Screen.Page", { title: "First draft" }, [node("one", "App.Editor", { label: "One" })]),
    node("second", "Screen.Page", { title: "Second draft" }, [node("two", "App.Editor", { label: "Two" })]),
  ]);
}

function tabs(current = "drafts", main = "first"): ComposedNode {
  return node("tabs", "Screen.TabView", { current, label: "Main" }, [
    node("drafts", "Screen.Tab", { label: "Drafts", icon: "book" }, [both(main)]),
    node("settings", "Screen.Tab", { label: "Settings", icon: "settings" }, [node("settings-page", "Screen.Page", { title: "Settings" }, [node("save", "Screen.Button", { label: "Save settings" })])]),
  ]);
}

async function mount(initial: ComposedNode) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const render = async (tree: ComposedNode) => {
    await act(async () => root.render(<OuroScreen catalog={catalog} components={{ "App.Editor": Editor }} tree={tree} onEvent={() => tree} onProblems={(found) => { throw new Error(JSON.stringify(found)); }} />));
  };
  await render(initial);
  return { host, render };
}

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

describe("OuroScreen confirmation opener", () => {
  it("keeps only the canonical question accessible on an ordinary page and rejects the previous control", async () => {
    const first = node("recipes", "Screen.Page", { title: "Recipes" }, [
      node("delete", "Screen.ConfirmDialog", { title: "Delete recipe?", confirmLabel: "Delete" }),
    ]);
    const both = { ...first, children: [...first.children, node("leave", "Screen.ConfirmDialog", { title: "Leave the group?", confirmLabel: "Leave" })] };
    const events: string[] = [];
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const render = async (tree: ComposedNode) => act(async () => root.render(<OuroScreen catalog={catalog} tree={tree} onEvent={(event) => {
      events.push(event.id);
      return tree;
    }} onProblems={(found) => { throw new Error(JSON.stringify(found)); }} />));
    await render(first);
    const previous = page.getByRole("button", { name: "Delete", exact: true }).element() as HTMLButtonElement;
    await render(both);
    await expect.poll(() => page.getByRole("alertdialog", { name: "Leave the group?", exact: true }).elements()).toHaveLength(1);
    expect(page.getByRole("alertdialog", { name: "Delete recipe?", exact: true }).elements()).toHaveLength(0);
    await act(async () => previous.click());
    expect(events).toEqual([]);
    await userEvent.click(page.getByRole("button", { name: "Leave", exact: true }));
    expect(events).toEqual(["leave"]);
  });

  it.each(["Screen.Button", "App.Opener"])("returns to a non-first %s control after cancelling a question", async (component) => {
    const openerCatalog = screenCatalog({
      "App.Opener": { description: "Opens a question.", namedBy: "label", props: { label: { description: "The opening control's name.", required: true, type: { kind: "string" } } }, events: { press: { description: "Ask the question." } } },
    });
    const base = node("recipes", "Screen.Page", { title: "Recipes" }, [
      node("unrelated", "Screen.Button", { label: "Unrelated" }),
      node("opener", component, { label: "Ask" }),
    ]);
    const question = { ...base, children: [...base.children, node("question", "Screen.ConfirmDialog", { title: "Leave the group?", confirmLabel: "Leave" })] };
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<OuroScreen catalog={openerCatalog} components={{
      "App.Opener": ({ emit }: OuroScreenPartProps) => <button data-test-harness="" onClick={() => emit("press")}>Ask</button>,
    }} tree={base} onEvent={(event) => event.id === "opener" ? question : base} onProblems={(found) => { throw new Error(JSON.stringify(found)); }} />));
    const opener = page.getByRole("button", { name: "Ask", exact: true }).element();
    await userEvent.click(page.getByRole("button", { name: "Ask", exact: true }));
    await expect.poll(() => page.getByRole("alertdialog", { name: "Leave the group?", exact: true }).elements()).toHaveLength(1);
    await userEvent.click(page.getByRole("button", { name: "Cancel", exact: true }));
    await expect.poll(() => page.getByRole("alertdialog").elements()).toHaveLength(0);
    await expect.poll(() => document.activeElement).toBe(opener);
  });
});

describe("OuroScreen TwoPages", () => {
  it("keeps real text, choices, caret, page scroll and node identity through hiding and main order changes", async () => {
    await page.viewport(1000, 700);
    const { host, render } = await mount(both());
    await userEvent.fill(page.getByRole("textbox", { name: "Two", exact: true }), "Keep this draft");
    await page.getByRole("checkbox", { name: "Keep Two", exact: true }).click();
    const input = page.getByRole("textbox", { name: "Two", exact: true }).element() as HTMLInputElement;
    input.focus();
    input.setSelectionRange(2, 6);
    const pane = host.querySelector<HTMLElement>('[data-two-page="second"]')!;
    pane.scrollTop = 340;
    await expect.poll(() => pane.scrollTop).toBe(340);
    await page.viewport(1000, 1800);
    await expect.poll(() => pane.scrollTop).toBe(0);
    await page.viewport(1000, 700);
    await expect.poll(() => pane.scrollTop).toBe(340);
    await page.viewport(390, 700);
    await expect.poll(() => pane.hidden).toBe(true);
    expect(page.getByRole("textbox", { name: "Two", exact: true }).elements()).toHaveLength(0);
    expect(page.getByRole("button", { name: "Outside Two", exact: true }).elements()).toHaveLength(0);
    await expect.poll(() => document.activeElement?.textContent).toBe("First draft");
    await page.viewport(1000, 700);
    await expect.poll(() => document.activeElement).toBe(input);
    expect(pane.scrollTop).toBe(340);
    expect(input.value).toBe("Keep this draft");
    expect(input.selectionStart).toBe(2);
    expect(input.selectionEnd).toBe(6);
    expect(page.getByRole("checkbox", { name: "Keep Two", exact: true }).element().getAttribute("aria-checked")).toBe("true");
    await render(both("second"));
    expect(host.querySelector("[data-two-page]")).toBe(pane);
    expect(page.getByRole("textbox", { name: "Two", exact: true }).element()).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(document.title).toBe("Second draft");
    expect(pane.scrollTop).toBe(340);
  });

  it("uses the full window and measured tab column without losing drafts on another tab", async () => {
    await page.viewport(1000, 700);
    const { host, render } = await mount(tabs());
    const first = host.querySelector<HTMLElement>('[data-two-page="first"]')!;
    await expect.poll(() => parseFloat(first.style.width)).toBe(444);
    expect(parseFloat(first.style.insetInlineStart)).toBe(112);
    await userEvent.fill(page.getByRole("textbox", { name: "Two", exact: true }), "Saved across tabs");
    const input = page.getByRole("textbox", { name: "Two", exact: true }).element();
    await render(tabs("settings"));
    expect(page.getByRole("textbox", { name: "Two", exact: true }).elements()).toHaveLength(0);
    await render(tabs("drafts", "second"));
    expect(page.getByRole("textbox", { name: "Two", exact: true }).element()).toBe(input);
    expect((input as HTMLInputElement).value).toBe("Saved across tabs");
  });

  it("keeps the other page out of keyboard order on a narrow window", async () => {
    await page.viewport(390, 700);
    const { host } = await mount(both("second"));
    page.getByRole("checkbox", { name: "Keep Two", exact: true }).element().focus();
    await pressTab();
    expect(document.activeElement).toBe(page.getByRole("button", { name: "Outside Two", exact: true }).element());
    expect(host.querySelector<HTMLElement>('[data-two-page="first"]')!.hidden).toBe(true);
    expect(page.getByRole("main", { name: "Second draft", exact: true }).elements()).toHaveLength(1);
    expect(page.getByRole("region", { name: "First draft", exact: true }).elements()).toHaveLength(0);
  });

  it("keeps hidden-page native questions window-global in canonical order when main changes", async () => {
    await page.viewport(390, 700);
    const questions = (main: string) => {
      const paired = both(main);
      return { ...paired, children: paired.children.map((child, index) => ({ ...child, children: [...child.children, node(`question-${index}`, "Screen.ConfirmDialog", { title: `Delete ${index === 0 ? "first" : "second"} draft?`, confirmLabel: "Delete draft" })] })) };
    };
    const { host, render } = await mount(questions("first"));
    expect([...document.querySelectorAll('[data-ouro-part="confirm-popup"]')].map((popup) => popup.getAttribute("role"))).toEqual(["alertdialog"]);
    const second = page.getByRole("alertdialog", { name: "Delete second draft?", exact: true });
    await expect.poll(() => second.elements()).toHaveLength(1);
    expect(host.querySelector<HTMLElement>('[data-two-page="second"]')!.hidden).toBe(true);
    expect(page.getByRole("alertdialog", { name: "Delete first draft?", exact: true }).elements()).toHaveLength(0);
    const popup = second.element();
    await render(questions("second"));
    expect(second.element()).toBe(popup);
    expect(host.querySelector<HTMLElement>("[data-two-page]")!.dataset.twoPage).toBe("second");
    expect(page.getByRole("alertdialog", { name: "Delete first draft?", exact: true }).elements()).toHaveLength(0);
  });

  it("uses Dialog motion for a hidden-page question and removes transforms under reduced motion", async () => {
    await page.viewport(390, 700);
    const paired = both();
    paired.children[1]!.children.push(node("question", "Screen.ConfirmDialog", { title: "Delete this draft?", confirmLabel: "Delete draft" }));
    await mount(paired);
    const popup = page.getByRole("alertdialog", { name: "Delete this draft?", exact: true }).element();
    expect(getComputedStyle(popup).transitionProperty).toContain("transform");
    expect(getComputedStyle(popup).transitionProperty).toContain("opacity");
    await commands.emulateMedia({ reducedMotion: "reduce" });
    expect(getComputedStyle(popup).transitionProperty).toBe("opacity");
    for (const state of ["data-starting-style", "data-ending-style"]) {
      popup.setAttribute(state, "");
      expect(getComputedStyle(popup).transform).toBe("none");
      popup.removeAttribute(state);
    }
  });
});
