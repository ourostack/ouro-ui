import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { IdeasBoard } from "@/registry/ouro/components/ouro/ideas-board/ideas-board";
import { createIdeas, type IdeasStore } from "@/registry/ouro/lib/ouro/ideas";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

let host: HTMLElement | undefined;
afterEach(() => host?.remove());

describe("IdeasBoard on a coarse pointer", () => {
  it("gives every button a 44px reach", async () => {
    host = document.createElement("div");
    host.style.padding = "24px 16px";
    document.body.append(host);
    const store = {
      load: async () => ({ yours: [{ id: "a", words: "a timer", state: "sent" }], others: [{ id: "b", words: "halve it", place: "idea" }] }),
    } as unknown as IdeasStore;
    await act(async () => createRoot(host!).render(<IdeasBoard ideas={createIdeas({ app: "Weeknights", questions: [], readBy: [], store })} />));
    const buttons = [...host.querySelectorAll("button")].filter((button) => button.checkVisibility());
    expect(buttons.map((button) => button.textContent)).toEqual(["Add a picture", "Send", "Change my words", "Take it down", "halve it", "I want this", "Take back my ideas"]);
    for (const button of buttons) {
      button.scrollIntoView({ block: "center" });
      const box = button.getBoundingClientRect();
      const reach = Math.max(0, (44 - box.height) / 2 - 1);
      const x = box.left + box.width / 2;
      expect(document.elementFromPoint(x, box.top - reach + 1)?.closest("button")).toBe(button);
      expect(document.elementFromPoint(x, box.bottom + reach - 1)?.closest("button")).toBe(button);
    }
  });
});
