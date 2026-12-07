import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { modalBodyProblems, modalSelector } from "../feel/checks/modal-body.ts";
import { knownModalBodies } from "../feel/checks/modal-body-known.ts";
import { sliced } from "./slice.ts";
import { cleanupStories, closeOverlay, openOverlay, overlayOpeners, renderStory, selectedStories, settle, stories } from "./stories.tsx";
import type { StoryEntry } from "./stories.tsx";

// Ouro Feel's modal-body check: every open Dialog, ConfirmDialog, Sheet, EditSheet and Popover in a story shows a body with
// rendered content, and no loading or error placeholder unless the story declares it (feel/checks/modal-body.ts). Each CI
// browser shard checks its own slice of the stories (test/slice.ts), so each story checks its own known findings: one that no
// longer shows fails that story.

async function problemsOf({ id, Story, parameters }: StoryEntry): Promise<string[]> {
  const host = await renderStory(Story);
  await settle();
  const problems: string[] = [];
  const known = knownModalBodies.filter((entry) => entry.story === id);
  const shown = new Set<string>();
  for (const opener of overlayOpeners(id, host, parameters)) {
    const popup = await openOverlay(opener);
    const modal = popup.matches(modalSelector) ? popup : popup.querySelector<HTMLElement>(modalSelector);
    if (modal !== null) {
      for (const problem of modalBodyProblems(modal, parameters.conformance?.placeholderBody)) {
        if (known.some((entry) => entry.opener === opener.name)) shown.add(opener.name);
        else problems.push(`"${opener.name}": ${problem}`);
      }
    }
    await closeOverlay();
  }
  for (const entry of known) if (!shown.has(entry.opener)) problems.push(`a known finding that no longer shows: remove ${id} / ${entry.opener} from feel/checks/modal-body-known.ts`);
  return problems;
}

describe("modal bodies", () => {
  beforeEach(async () => {
    await page.viewport(1280, 800);
  });
  afterEach(cleanupStories);

  it.each(sliced(selectedStories, "feel: modal bodies"))("$id opens every modal onto rendered content", async (entry) => {
    expect((await problemsOf(entry)).join("\n")).toBe("");
  });

  it("names only stories that exist", () => {
    const ids = stories.map((entry) => entry.id);
    for (const { story: id, opener } of knownModalBodies) expect(ids, `${id} (${opener})`).toContain(id);
  });

  it("gives every known finding an open issue and a reason", () => {
    for (const entry of knownModalBodies) {
      expect(entry.issue).toBeGreaterThan(0);
      expect(entry.reason.trim()).not.toBe("");
    }
  });
});

describe("modal body check proves it can fail", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  function mount(html: string): HTMLElement {
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    return host.firstElementChild as HTMLElement;
  }

  const popup = (body: string) => `<div data-ouro="dialog"><h2 data-slot="dialog-title">Title</h2><div data-ouro-part="content" style="min-height:20px">${body}</div></div>`;

  it("faults a body with no text and no control", () => {
    expect(modalBodyProblems(mount(popup("<div style='height:20px'></div>"))).join()).toContain("its body is empty");
  });

  it("faults a body that has no size", () => {
    expect(modalBodyProblems(mount(popup("").replace("min-height:20px", "display:none"))).join()).toContain("has no size");
  });

  it("faults a body that is only a loading word, a skeleton or a busy region", () => {
    expect(modalBodyProblems(mount(popup("<p>Loading…</p>"))).join()).toContain("placeholder");
    expect(modalBodyProblems(mount(popup("<div data-ouro='skeleton' style='height:20px;width:20px'></div><button>Go</button>"))).join()).toContain("skeleton placeholder");
    expect(modalBodyProblems(mount(popup("<div aria-busy='true'>Saving</div>"))).join()).toContain("aria-busy placeholder");
  });

  it("lets a declared placeholder through, but never an empty body", () => {
    expect(modalBodyProblems(mount(popup("<p>Loading…</p>")), "loading story")).toEqual([]);
    expect(modalBodyProblems(mount(popup("<div style='height:20px'></div>")), "loading story").join()).toContain("empty");
  });

  it("passes a body with text or a control", () => {
    expect(modalBodyProblems(mount(popup("<p>Delete this file?</p>")))).toEqual([]);
    expect(modalBodyProblems(mount(popup("<button>Save</button>")))).toEqual([]);
  });

  it("does not count the title as body", () => {
    expect(modalBodyProblems(mount(popup(""))).join()).toContain("empty");
  });
});
