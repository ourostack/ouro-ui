import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { NavLink } from "./site-nav";

const roots: Root[] = [];
let hosts: Element[] = [];

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.forEach((host) => host.remove());
  hosts = [];
});

describe("NavLink", () => {
  it("balances a name that wraps, so a column never ends its last line on one word", async () => {
    const host = document.createElement("div");
    host.style.width = "170px";
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<NavLink page={{ path: "/docs/ax-adopt/", label: "Make your CLI conformant" }} current="/" hint={false} />));
    const label = host.querySelector("a span span") as HTMLElement;
    expect(getComputedStyle(label).textWrapStyle).toBe("balance");
    const range = document.createRange();
    range.selectNodeContents(label.firstChild as Text);
    const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
    expect(lines.size).toBeGreaterThan(1);
    const last = [...range.getClientRects()].filter((rect) => Math.round(rect.top) === Math.max(...lines));
    expect(last.reduce((sum, rect) => sum + rect.width, 0)).toBeGreaterThan(70);
  });
});
