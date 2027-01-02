import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { BrowserStore } from "@/registry/ouro/lib/ouro/app-host-browser";
import type { Message } from "@/registry/ouro/lib/ouro/app-host-core";
import { groceries } from "./groceries.brain";
import OuroAppDemo from "./ouro-app.demo";

let root: Root | undefined;
async function open() {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  root.render(<OuroAppDemo />);
  await expect.element(page.getByRole("textbox")).toBeVisible();
}
const close = () => {
  root?.unmount();
  root = undefined;
};
const items = () => [...document.querySelectorAll('[data-ouro="ouro-app"] [data-ouro="item"]')].map((item) => item.textContent.replace("Delete", ""));

afterEach(async () => {
  vi.restoreAllMocks();
  close();
  document.body.replaceChildren();
  await new Promise((resolve) => {
    const request = indexedDB.deleteDatabase("ouro-app:groceries");
    request.onsuccess = request.onerror = resolve;
  });
});

it("adds, deletes with a confirm question, saves, and opens again as it was", async () => {
  await open();
  await expect.poll(items).toEqual(["Lemons", "Orzo", "Parsley"]);
  await userEvent.type(page.getByRole("textbox", { name: "Something to buy" }), "Feta{Enter}");
  await expect.poll(items).toEqual(["Lemons", "Orzo", "Parsley", "Feta"]);
  await expect.element(page.getByRole("textbox", { name: "Something to buy" })).toHaveValue("");

  await userEvent.click(page.getByRole("button", { name: "Delete Orzo" }));
  await expect.element(page.getByRole("alertdialog", { name: "Delete Orzo?" })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Cancel" }));
  await expect.poll(() => document.activeElement?.getAttribute("aria-label")).toBe("Delete Orzo");
  expect(items()).toHaveLength(4);

  await userEvent.click(page.getByRole("button", { name: "Delete Orzo" }));
  await userEvent.click(page.getByRole("alertdialog").getByRole("button", { name: "Delete" }));
  await expect.poll(items).toEqual(["Lemons", "Parsley", "Feta"]);
  await expect.poll(() => document.activeElement?.textContent).toBe("Groceries");

  close();
  document.body.replaceChildren();
  await open();
  await expect.poll(items).toEqual(["Lemons", "Parsley", "Feta"]);
});

it("closes the question with the browser's back, and stays on the page", async () => {
  history.pushState({ before: true }, "");
  history.pushState({ page: "groceries" }, "");
  await open();
  await userEvent.click(page.getByRole("button", { name: "Delete Lemons" }));
  await expect.element(page.getByRole("alertdialog")).toBeVisible();
  history.back();
  await expect.poll(() => document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(items()).toContain("Lemons");
  expect(history.state).toMatchObject({ page: "groceries" });
});

it("opens the list on a second try", async () => {
  const perform = BrowserStore.prototype.perform;
  let failed = false;
  vi.spyOn(BrowserStore.prototype, "perform").mockImplementation(function (this: BrowserStore, ...given) {
    if (failed) return perform.apply(this, given);
    failed = true;
    return Promise.reject(new DOMException("no", "UnknownError"));
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  root.render(<OuroAppDemo />);
  await userEvent.click(page.getByRole("button", { name: "Try again" }));
  await expect.poll(items).toEqual(["Lemons", "Orzo", "Parsley"]);
});

it("says when the list didn't open or a change isn't saved, and tries again", async () => {
  const brain = groceries();
  const tell = async (message: object) => JSON.stringify(await brain({ v: 3, now: 0, ...message } as Message));
  const answer = (id: string, error?: string) => tell({ type: "answer", id, result: error ? { ok: false, error } : { ok: true, value: new TextEncoder().encode('[{"id":1,"name":"Milk"}]') } });
  await tell({ type: "start" });
  expect(await answer("open-1", "locked")).toContain("Your list didn't open");
  expect(await tell({ type: "event", id: "again", event: "press" })).toContain("file-read");
  expect(await answer("open-2")).toContain("Milk");
  expect(await tell({ type: "event", id: "add", event: "add", value: { words: " Rice " } })).toContain("Rice added");
  expect(await answer("save-1", "refused")).toContain("Your last change isn't saved");
  expect(await tell({ type: "event", id: "again", event: "press" })).toContain("save-2");
  expect(await answer("save-2")).not.toContain("isn't saved");
});
