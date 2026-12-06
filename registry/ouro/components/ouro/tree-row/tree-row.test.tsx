import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { TreeRow } from "@/registry/ouro/components/ouro/tree-row/tree-row";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

async function render(node: React.ReactNode) {
  const host = document.createElement("div");
  host.style.width = "320px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return host;
}

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
});

const mainOf = (host: HTMLElement, name: string) => [...host.querySelectorAll<HTMLButtonElement>('[data-ouro-part="main"]')].find((b) => b.textContent?.includes(name))!;

describe("TreeRow", () => {
  it("lines a leaf's name up with a branch's: the gutter is as wide as the chevron", async () => {
    const host = await render(
      <>
        <TreeRow label="Builds" expanded={false} onToggle={() => {}} />
        <TreeRow label="Inbox" />
      </>,
    );
    const left = (name: string) => mainOf(host, name).getBoundingClientRect().left;
    expect(left("Inbox")).toBe(left("Builds"));
  });

  it("indents each depth by 24px", async () => {
    const host = await render(
      <>
        <TreeRow label="A" />
        <TreeRow label="B" depth={2} />
      </>,
    );
    expect(mainOf(host, "B").getBoundingClientRect().left - mainOf(host, "A").getBoundingClientRect().left).toBe(48);
  });

  it("draws your own face and trailing mark in the row, and fills only the selected row", async () => {
    const host = await render(
      <>
        <TreeRow label="One" face={<i data-face="" />} trailing={<b data-count="">3</b>} selected onSelect={() => {}} />
        <TreeRow label="Two" onSelect={() => {}} />
      </>,
    );
    expect(mainOf(host, "One").querySelector("[data-face]")).not.toBeNull();
    expect(mainOf(host, "One").querySelector("[data-count]")?.textContent).toBe("3");
    expect(mainOf(host, "One").getAttribute("aria-current")).toBe("true");
    expect(mainOf(host, "Two").hasAttribute("aria-current")).toBe(false);
    expect(getComputedStyle(mainOf(host, "One")).backgroundColor).not.toBe(getComputedStyle(mainOf(host, "Two")).backgroundColor);
  });

  it("takes an element as its name, and names the chevron from toggleLabel", async () => {
    const host = await render(<TreeRow label={<i data-name="">Builds</i>} expanded={false} onToggle={() => {}} toggleLabel="Expand Builds" />);
    expect(mainOf(host, "Builds").querySelector("[data-name]")).not.toBeNull();
    expect(host.querySelector('button[aria-label="Expand Builds"]')).not.toBeNull();
  });

  it("opens and closes from the chevron, and from the whole row when nothing is chosen by it", async () => {
    const onToggle = vi.fn();
    const host = await render(<TreeRow label="Builds" expanded={false} onToggle={onToggle} toggleLabel="Expand Builds" />);
    await userEvent.click(host.querySelector<HTMLElement>('button[aria-label="Expand Builds"]')!);
    expect(onToggle).toHaveBeenLastCalledWith(true);
    await userEvent.click(mainOf(host, "Builds"));
    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  it("keeps the row for choosing and the chevron for opening when onSelect is given", async () => {
    const onToggle = vi.fn();
    const onSelect = vi.fn();
    const host = await render(<TreeRow label="Builds" expanded onToggle={onToggle} onSelect={onSelect} />);
    await userEvent.click(mainOf(host, "Builds"));
    expect([onSelect.mock.calls.length, onToggle.mock.calls.length]).toEqual([1, 0]);
    await userEvent.click(host.querySelector<HTMLElement>('button[aria-expanded="true"]')!);
    expect(onToggle).toHaveBeenLastCalledWith(false);
  });

  it("shows its rows while open and hides them closed", async () => {
    const tree = (expanded: boolean) => (
      <TreeRow label="Builds" expanded={expanded} onToggle={() => {}}>
        <TreeRow label="Nightly" />
      </TreeRow>
    );
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(tree(true)));
    expect(mainOf(host, "Nightly").checkVisibility()).toBe(true);
    await act(async () => root.render(tree(false)));
    await vi.waitFor(() => expect(mainOf(host, "Nightly").checkVisibility()).toBe(false));
  });
});
