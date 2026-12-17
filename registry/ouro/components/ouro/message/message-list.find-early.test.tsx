import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";

// Its own file, so no list has rendered in the page: only the render below can have asked for the find layer's code.
describe("MessageList find code", () => {
  it("is fetched as a list with a find renders, before any effect runs, and not for a list without one", async () => {
    const fetched = () => performance.getEntriesByType("resource").some((entry) => /\/components\/ouro\/message\/message-list-parts\.tsx/.test(entry.name));
    renderToString(<MessageList label="Chat" />);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(fetched()).toBe(false);
    renderToString(<MessageList label="Chat" find={{ query: "lunch" }} />);
    await expect.poll(fetched).toBe(true);
  });
});
