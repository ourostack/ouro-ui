import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { inspect } from "../feel/probe/inspection";
import { CodeBlock } from "@/registry/ouro/components/ouro/code-block/code-block";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { Table } from "@/registry/ouro/components/ouro/table/table";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  root = host = undefined;
});

const rows = [
  { task: "Launch post", owner: "Mara Quill", status: "Waiting on the final copy", channel: "Announcements", due: "Friday" },
  { task: "Demo video", owner: "Jonah Vale", status: "Recording", channel: "Engineering", due: "Thursday" },
];

function chain(element: Element) {
  const parts: string[] = [];
  for (let at: Element | null = element; at; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (style.overflowX !== "visible" || style.overflowY !== "visible") {
      parts.push(`${at.tagName.toLowerCase()}[${at.getAttribute("data-ouro") ?? at.getAttribute("data-scroll-viewport") ?? ""}] x:${style.overflowX} y:${style.overflowY} client:${at.clientWidth}x${at.clientHeight} scroll:${at.scrollWidth}x${at.scrollHeight}`);
    }
  }
  return parts.join(" < ");
}

describe("Ouro Feel text cut check on a Message with wide content", () => {
  it("shows a wide table and code in a bubble with no line lost to an edge that does not scroll", async () => {
    host = document.createElement("div");
    host.style.cssText = "max-width:360px;min-width:0";
    document.body.append(host);
    root = createRoot(host);
    await act(async () =>
      root!.render(
        <Message variant="chat" role="assistant" name="Mara Quill" time="9:41 AM">
          <Table
            caption="Launch tasks"
            rows={rows}
            rowKey="task"
            columns={[
              { key: "task", header: "Task" },
              { key: "owner", header: "Owner" },
              { key: "status", header: "Status" },
              { key: "channel", header: "Channel" },
              { key: "due", header: "Due" },
            ]}
          />
          <CodeBlock language="bash" code="curl https://api.example.com/v1/launches?status=waiting&owner=mara" />
        </Message>,
      ),
    );
    const found = inspect();
    const cut = found.details.filter((detail) => detail.measure === "clippedTextLines");
    const described = cut.map((detail) => chain(document.querySelector(detail.selector)!));
    expect(described).toEqual([]);
  });
});
