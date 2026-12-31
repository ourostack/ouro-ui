import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { createIdeas, type Ideas, type IdeasStore } from "@/registry/ouro/lib/ouro/ideas";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { useIdeas } from "@/registry/ouro/lib/ouro/use-ideas";

let root: Root | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
});

const make = () => createIdeas({ app: "Weeknights", questions: [], readBy: [], store: {} as IdeasStore });
const Draft = ({ ideas }: { ideas: Ideas | undefined }) => <p>{useIdeas(ideas)?.draft ?? "none"}</p>;

describe("useIdeas", () => {
  it("draws again when the board changes, and follows nothing without one", async () => {
    const host = document.createElement("div");
    root = createRoot(host);
    const ideas = make();
    await act(async () => root!.render(<Draft ideas={undefined} />));
    expect(host.textContent).toBe("none");
    await act(async () => root!.render(<Draft ideas={ideas} />));
    expect(host.textContent).toBe("");
    await act(async () => ideas.setDraft("a timer"));
    expect(host.textContent).toBe("a timer");
    await act(async () => root!.render(<Draft ideas={undefined} />));
    expect(host.textContent).toBe("none");
  });

  it("starts from an empty board on a server, whatever this one holds", () => {
    const ideas = make();
    ideas.setDraft("a timer");
    expect(renderToString(<Draft ideas={ideas} />)).toBe("<p></p>");
    expect(renderToString(<Draft ideas={undefined} />)).toBe("<p>none</p>");
  });
});
