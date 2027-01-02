import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { createIdeas } from "@/registry/ouro/lib/ouro/ideas";
import { IdeasDemo } from "./ideas-demo";
import { behind, kitchen, sides, weeknights } from "./ideas-kitchen";

let root: Root;
let host: HTMLElement;

beforeEach(async () => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<IdeasDemo />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function seeAs(who: string) {
  await userEvent.click(page.getByRole("combobox", { name: "See it as somebody who" }));
  await userEvent.click(page.getByRole("option", { name: who, exact: true }));
}

const openBoard = () => userEvent.click(page.getByRole("button", { name: /^Got an idea\?/ }));

describe("the idea board's demo", () => {
  it("offers everybody who meets the board, and shows each of them what they get", async () => {
    // What each side says that no other would, on the board or on the recipe.
    const said: Record<string, [at: "board" | "recipe", words: string]> = {
      new: ["board", "keep the screen on while i'm cooking"],
      sent: ["board", "No answer yet."],
      asked: ["recipe", "There's a drawing of your idea"],
      arrived: ["recipe", "It's in: a timer on each step so i stop burning the garlic"],
      wants: ["board", "You and 2 others want this. We'll tell you when it's in the app."],
      wanted: ["recipe", "It's in: can the steps have a timer"],
      reads: ["board", "read the steps out loud, my hands are always covered in flour"],
      meets: ["recipe", "New: the timer"],
      no: ["board", "No. The heart already keeps the ones you like, and stars wouldn't help you pick dinner."],
      kept: ["board", "This one isn't going on the board, because it says where somebody lives. Send it without that and we'll look again."],
      reports: ["board", "my flatmate's cooking is rubbish, ban him"],
      only: ["board", "halve a recipe"],
      crowd: ["board", "Start writing to find the rest."],
      gone: ["board", "The list would sort itself by aisle."],
    };
    expect(Object.keys(said)).toEqual(sides.map((side) => side.id));
    for (const side of sides) {
      await seeAs(side.who);
      const [at, words] = said[side.id]!;
      if (at === "board") await openBoard();
      await expect.element(page.elementLocator(host).getByText(words).first(), { message: side.who }).toBeVisible();
    }
    for (const side of behind) {
      await seeAs(side.who);
      await expect.element(page.elementLocator(host).getByText(side.gets.split("\n")[0]!, { exact: false })).toBeVisible();
      expect(host.querySelector('[data-ouro="ideas-board"]')).toBeNull();
    }
  });

  it("sends an idea and goes back to the recipe with the keyboard alone, and asks nothing of any server", async () => {
    const fetched = vi.spyOn(window, "fetch");
    try {
      await act(async () => page.getByRole("button", { name: /^Got an idea\?/ }).element().focus());
      await userEvent.keyboard("{Enter}");
      await expect.element(page.getByRole("button", { name: "Garlic noodles" })).toHaveFocus();
      await act(async () => page.getByRole("textbox").element().focus());
      await userEvent.keyboard("a bigger font for the steps");
      await act(async () => page.getByRole("button", { name: "Send" }).element().focus());
      await userEvent.keyboard("{Enter}");
      await expect.element(page.elementLocator(host).getByText("a bigger font for the steps")).toBeVisible();
      await act(async () => page.getByRole("button", { name: "Garlic noodles" }).element().focus());
      await userEvent.keyboard("{Enter}");
      await expect.element(page.getByRole("heading", { name: "Garlic noodles" })).toHaveFocus();
      expect(fetched).not.toHaveBeenCalled();
    } finally {
      fetched.mockRestore();
    }
  });

  it("takes the person whose idea is in straight to it, with their words under it", async () => {
    await seeAs("Their idea is in");
    await openBoard();
    await expect.element(page.elementLocator(host).getByText("Your idea")).toBeVisible();
    await expect.element(page.getByRole("heading", { name: "Got an idea?" })).not.toBeInTheDocument();
  });

  it("shows what an agent reads and can do, which follows what the person did", async () => {
    await seeAs("Got an answer");
    await userEvent.click(page.getByRole("button", { name: "What an agent sees" }));
    await expect.poll(() => host.textContent).toContain('"id": "yes"');
    await openBoard();
    await userEvent.click(page.getByRole("button", { name: "Yes, that!" }));
    await expect.poll(() => host.textContent).toContain('"state": "yes"');
    expect(host.textContent).not.toContain('"id": "yes"');
  });

  it("lets an agent do every side's things through the same board", async () => {
    const as = async (id: string) => {
      const ideas = createIdeas({ ...weeknights, store: kitchen(sides.find((side) => side.id === id)!.page), show: () => {} });
      await ideas.refresh();
      return ideas.agent;
    };
    const sent = await (await as("new")).run({ action: "send", words: "halve it for me" });
    expect(sent.yours).toMatchObject([{ words: "halve it for me", state: "sent" }]);
    expect((await (await as("asked")).run({ action: "yes", id: "mine" })).yours).toMatchObject([{ state: "yes" }]);
    expect((await (await as("kept")).run({ action: "change-words", id: "mine", words: "share my shopping" })).yours).toMatchObject([{ words: "share my shopping", state: "sent" }]);
    expect((await (await as("no")).run({ action: "take-down", id: "mine" })).yours).toEqual([]);
    expect((await (await as("sent")).run({ action: "take-all-back" })).yours).toEqual([]);
    const wanted = await (await as("reads")).run({ action: "want", id: "grams", on: true });
    expect(wanted.others?.find((idea) => idea.id === "grams")).toMatchObject({ wanted: true });
    const reported = await (await as("reports")).run({ action: "report", id: "rude" });
    expect(reported.others?.map((idea) => idea.id)).not.toContain("rude");
  });
});
