import { afterEach, describe, expect, it } from "vitest";
import { updatePlacementProblem } from "@/registry/ouro/lib/ouro/update-placement";
import { cleanupStories, renderStory, settle, stories } from "./stories.tsx";

afterEach(cleanupStories);

// Every story that draws an update surface or chit puts it somewhere an update belongs, so a Sheet, a modal or an
// oversized container fails here and not only in a development console.
describe("update placement in stories", () => {
  const updateStories = stories.filter((entry) => /update/i.test(entry.id));

  it("finds the update stories", () => {
    expect(updateStories.length).toBeGreaterThan(0);
  });

  it.each(updateStories)("$id puts every update surface and chit where an update belongs", async ({ Story }) => {
    const host = await renderStory(Story);
    await settle();
    const found = [...host.querySelectorAll('[data-ouro="update-surface"], [data-ouro-update-chit]')];
    for (const node of found) expect(updatePlacementProblem(node, node.getAttribute("data-presentation") === "window")).toBeNull();
  });

  it("names a Sheet, a modal and a tall lone container", () => {
    const inSheet = document.body.appendChild(document.createElement("div"));
    inSheet.setAttribute("data-ouro", "sheet");
    expect(updatePlacementProblem(inSheet.appendChild(document.createElement("div")))).toBe("sheet");
    inSheet.remove();
    const modal = document.body.appendChild(document.createElement("div"));
    modal.setAttribute("aria-modal", "true");
    expect(updatePlacementProblem(modal.appendChild(document.createElement("div")))).toBe("modal");
    modal.remove();
    const tall = document.body.appendChild(document.createElement("div"));
    tall.style.height = "300px";
    const node = tall.appendChild(document.createElement("div"));
    node.style.height = "40px";
    expect(updatePlacementProblem(node)).toBe("tall");
    expect(updatePlacementProblem(node, true)).toBeNull();
    tall.remove();
  });
});
