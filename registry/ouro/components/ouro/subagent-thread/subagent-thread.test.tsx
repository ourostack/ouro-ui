import { useState, type ReactNode } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { SubagentThread } from "@/registry/ouro/components/ouro/subagent-thread/subagent-thread";
import { ThreadLayout } from "@/registry/ouro/components/ouro/thread-layout/thread-layout";
import { ThreadRail } from "@/registry/ouro/components/ouro/thread-rail/thread-rail";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode, width = 480) {
  const host = document.createElement("div");
  host.style.width = `${width}px`;
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return {
    host,
    rerender: (next: ReactNode) => act(async () => root.render(next)),
    get row() {
      return host.querySelector<HTMLElement>('[data-ouro="subagent-thread"]')!;
    },
    part(name: string) {
      return host.querySelector<HTMLElement>(`[data-slot="subagent-thread-${name}"]`);
    },
    get button() {
      return host.querySelector<HTMLButtonElement>('[data-ouro-control="subagent-thread"][data-ouro-part="open"]');
    },
  };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

const said = () => warn.mock.calls.map((call: unknown[]) => String(call[0]));

const run = {
  name: "Research helper",
  task: "Find three weeknight dinners",
  latest: "Reading recipes/roast.md",
  summary: "Found three, all under 40 minutes.",
};

function shade(value: string) {
  const probe = document.createElement("span");
  probe.style.color = value;
  document.body.append(probe);
  mounted.push(probe);
  return getComputedStyle(probe).color;
}

describe("SubagentThread", () => {
  it("shows who, what for and where it stands, with what they do now while running and what came of it once done", async () => {
    const view = await render(<SubagentThread {...run} status="running" />);
    expect(view.part("name")!.textContent).toBe("Research helper");
    expect(view.part("task")!.textContent).toBe("Find three weeknight dinners");
    expect(view.part("note")!.textContent).toBe("Reading recipes/roast.md");
    expect(view.row.querySelector('[data-ouro="spinner"]')).not.toBeNull();
    expect(getComputedStyle(view.part("name")!).fontWeight).toBe("500");
    expect(getComputedStyle(view.part("note")!).color).toBe(shade("var(--muted-foreground)"));
    expect(getComputedStyle(view.part("task")!).color).toBe(shade("var(--foreground)"));
    await view.rerender(<SubagentThread {...run} status="done" />);
    expect(view.part("note")!.textContent).toBe("Found three, all under 40 minutes.");
    expect(view.row.querySelector('[data-ouro="spinner"]')).toBeNull();
    expect(view.part("icon")!.firstElementChild!.getAttribute("d")).toBe("m3.5 8.5 3 3 6-7");
    // The tick alone: no cross or clock drawn over it.
    expect(view.part("icon")!.childElementCount).toBe(1);
    expect(getComputedStyle(view.part("icon")!).color).toBe(shade("var(--success)"));
    await view.rerender(<SubagentThread name="Research helper" task="Find three weeknight dinners" status="done" />);
    expect(view.part("note")).toBeNull();
    expect(view.part("meta")).toBeNull();
  });

  it("says each status in words, shows Failed and Waiting for you, and names the row with it", async () => {
    const view = await render(<SubagentThread {...run} status="running" />);
    await expect.element(page.getByRole("article", { name: /^Research helper Find three weeknight dinners ?, running$/ })).toBeVisible();
    await view.rerender(<SubagentThread {...run} status="done" />);
    await expect.element(page.getByRole("article", { name: /^Research helper Find three weeknight dinners ?, done$/ })).toBeVisible();
    expect(view.part("status")).toBeNull();
    await view.rerender(<SubagentThread {...run} status="failed" summary="Couldn't read the shared calendar." />);
    await expect.element(page.getByRole("article", { name: /^Research helper Find three weeknight dinners ?, failed$/ })).toBeVisible();
    expect(view.part("note")!.textContent).toBe("Failed: Couldn't read the shared calendar.");
    expect(getComputedStyle(view.part("status")!).color).toBe(shade("var(--destructive)"));
    expect(view.part("icon")!.firstElementChild!.getAttribute("d")).toBe("m4.5 4.5 7 7m0-7-7 7");
    expect(view.part("icon")!.childElementCount).toBe(1);
    await view.rerender(<SubagentThread {...run} status="waiting" latest="Asking to add a package" />);
    await expect.element(page.getByRole("article", { name: /^Research helper Find three weeknight dinners ?, waiting for you$/ })).toBeVisible();
    expect(view.part("note")!.textContent).toBe("Waiting for you: Asking to add a package");
    expect(getComputedStyle(view.part("status")!).color).toBe(shade("var(--warning)"));
    expect(view.part("icon")!.querySelector("circle")).not.toBeNull();
    // The clock alone: its face and hands, and no tick or cross.
    expect([...view.part("icon")!.children].map((child) => child.tagName)).toEqual(["circle", "path"]);
    // Words alone when there is nothing to add.
    await view.rerender(<SubagentThread name="Research helper" task="Find three weeknight dinners" status="failed" />);
    expect(view.part("note")!.textContent).toBe("Failed");
    expect(view.row.getAttribute("data-status")).toBe("failed");
  });

  it("shows how many steps and for how long, short, and leaves out what it cannot read", async () => {
    const view = await render(<SubagentThread {...run} status="done" steps={12} duration={64} />);
    expect(view.part("meta")!.textContent).toBe("12 steps · 1m 4s");
    await view.rerender(<SubagentThread {...run} status="done" steps={1} />);
    expect(view.part("meta")!.textContent).toBe("1 step");
    await view.rerender(<SubagentThread {...run} status="done" steps={0} duration={9.4} />);
    expect(view.part("meta")!.textContent).toBe("0 steps · 9.4s");
    await view.rerender(<SubagentThread {...run} status="done" steps={2.5} duration={-1} />);
    expect(view.part("meta")).toBeNull();
    await view.rerender(<SubagentThread {...run} status="done" steps={-1} duration={3} />);
    expect(view.part("meta")!.textContent).toBe("3s");
  });

  it("centres the status icon on the first line, however many lines follow", async () => {
    const view = await render(<SubagentThread {...run} status="done" steps={12} duration={64} />, 280);
    const icon = view.part("icon")!.getBoundingClientRect();
    const name = view.part("name")!.getClientRects()[0]!;
    expect(Math.abs(icon.top + icon.height / 2 - (name.top + name.height / 2))).toBeLessThanOrEqual(1.5);
    expect(view.part("body")!.getBoundingClientRect().height).toBeGreaterThan(icon.height * 3);
  });

  it("has a button only with onOpen, named with the helper, saying and showing whether the thread is open", async () => {
    const view = await render(<SubagentThread {...run} status="running" />);
    expect(view.button).toBeNull();
    const onOpen = vi.fn();
    await view.rerender(<SubagentThread {...run} status="running" onOpen={onOpen} />);
    const button = page.getByRole("button", { name: "Open thread for Research helper" });
    await expect.element(button).toHaveAttribute("aria-expanded", "false");
    expect(view.button!.getAttribute("data-variant")).toBe("outline");
    await userEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
    await view.rerender(<SubagentThread {...run} status="running" onOpen={onOpen} open openLabel="Show steps" />);
    await expect.element(page.getByRole("button", { name: "Show steps for Research helper" })).toHaveAttribute("aria-expanded", "true");
    // Filled while open, so the person sees whose thread is showing.
    expect(view.button!.getAttribute("data-variant")).toBe("soft");
  });

  it("opens the thread in a ThreadLayout, and focus comes back to Open thread when it closes", async () => {
    function Conversation() {
      const [open, setOpen] = useState(false);
      return (
        <div style={{ height: 400 }}>
          <ThreadLayout
            conversation={<SubagentThread {...run} status="done" open={open} controls="helper-rail" onOpen={() => setOpen(true)} />}
            thread={
              open ? (
                <ThreadRail id="helper-rail" label="Research helper's thread" title="Research helper" onClose={() => setOpen(false)}>
                  <p>Read recipes/roast.md</p>
                </ThreadRail>
              ) : null
            }
          />
        </div>
      );
    }
    const view = await render(<Conversation />, 720);
    await act(async () => view.button!.focus());
    await userEvent.keyboard("{Enter}");
    const rail = page.getByRole("complementary", { name: "Research helper", exact: true });
    await expect.element(rail).toBeVisible();
    expect(view.button!.getAttribute("aria-expanded")).toBe("true");
    expect(view.button!.getAttribute("aria-controls")).toBe("helper-rail");
    expect(rail.element().id).toBe("helper-rail");
    expect(rail.element().contains(document.activeElement)).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.element(rail).not.toBeInTheDocument();
    await expect.poll(() => document.activeElement).toBe(view.button);
    expect(view.button!.getAttribute("aria-expanded")).toBe("false");
    expect(view.button!.hasAttribute("aria-controls")).toBe(false);
  });

  it("says nothing in development with only its own props", async () => {
    await render(<SubagentThread {...run} status="waiting" steps={2} duration={12} onOpen={() => {}} open={false} openLabel="Show steps" className="mt-1" />);
    expect(warn).not.toHaveBeenCalled();
  });

  it("renders in server HTML and hydrates without a mismatch", async () => {
    const node = <SubagentThread {...run} status="done" steps={12} duration={64} onOpen={() => {}} />;
    const html = renderToString(node);
    expect(html).toContain('data-ouro="subagent-thread"');
    expect(html).toContain("12 steps · 1m 4s");
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    mounted.push(host);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await act(async () => {
      roots.push(hydrateRoot(host, node));
    });
    expect(errors).not.toHaveBeenCalled();
  });

  it("renders an unknown status as done and names the fix", async () => {
    // @ts-expect-error completed is not a status.
    const view = await render(<SubagentThread {...run} status="completed" />);
    expect(view.row.getAttribute("data-status")).toBe("done");
    // @ts-expect-error error is not a status.
    await render(<SubagentThread {...run} status="error" />);
    // @ts-expect-error unknown is not a status.
    await render(<SubagentThread {...run} status="unknown" />);
    for (const guess of ["pending", "working", "complete", "success", "blocked"]) {
      // @ts-expect-error none of these is a status.
      await render(<SubagentThread {...run} status={guess} />);
    }
    expect(said()).toEqual(
      expect.arrayContaining([
        '[ouro-ui] SubagentThread: status="completed" is not a status; use "running", "done", "failed" or "waiting". Fix: <SubagentThread status="done">.',
        '[ouro-ui] SubagentThread: status="error" is not a status; use "running", "done", "failed" or "waiting". Fix: <SubagentThread status="failed">.',
        '[ouro-ui] SubagentThread: status="unknown" is not a status; use "running", "done", "failed" or "waiting". Fix: <SubagentThread status="done">.',
        '[ouro-ui] SubagentThread: status="pending" is not a status; use "running", "done", "failed" or "waiting". Fix: <SubagentThread status="running">.',
        '[ouro-ui] SubagentThread: status="working" is not a status; use "running", "done", "failed" or "waiting". Fix: <SubagentThread status="running">.',
        '[ouro-ui] SubagentThread: status="complete" is not a status; use "running", "done", "failed" or "waiting". Fix: <SubagentThread status="done">.',
        '[ouro-ui] SubagentThread: status="success" is not a status; use "running", "done", "failed" or "waiting". Fix: <SubagentThread status="done">.',
        '[ouro-ui] SubagentThread: status="blocked" is not a status; use "running", "done", "failed" or "waiting". Fix: <SubagentThread status="waiting">.',
      ]),
    );
  });

  it("names the fix for a guessed prop in development", async () => {
    // @ts-expect-error state is not a prop.
    await render(<SubagentThread {...run} status="running" state="working" />);
    // @ts-expect-error agent is not a prop.
    await render(<SubagentThread {...run} status="running" agent="Research helper" />);
    // @ts-expect-error title is not a prop.
    await render(<SubagentThread {...run} status="running" title="Find dinners" />);
    // @ts-expect-error description is not a prop.
    await render(<SubagentThread {...run} status="running" description="Find dinners" />);
    // @ts-expect-error result is not a prop.
    await render(<SubagentThread {...run} status="running" result="Found three" />);
    // @ts-expect-error onClick is not a prop.
    await render(<SubagentThread {...run} status="running" onClick={() => {}} />);
    expect(said()).toEqual(
      expect.arrayContaining([
        '[ouro-ui] SubagentThread: state is not a prop; where the work stands is status. Fix: <SubagentThread status="running">.',
        '[ouro-ui] SubagentThread: agent is not a prop; who did the work is name. Fix: <SubagentThread name="Research helper">.',
        '[ouro-ui] SubagentThread: title is not a prop; what they were asked is task. Fix: <SubagentThread task="Find three dinners">.',
        '[ouro-ui] SubagentThread: description is not a prop; what they were asked is task. Fix: <SubagentThread task="Find three dinners">.',
        '[ouro-ui] SubagentThread: result is not a prop; what came of it is summary. Fix: <SubagentThread summary="Found three">.',
        "[ouro-ui] SubagentThread: onClick is not a prop; the button calls onOpen. Fix: <SubagentThread onOpen={openThread}>.",
      ]),
    );
  });

  it("names the fix for an appearance class, and leaves a layout class alone", async () => {
    await render(<SubagentThread {...run} status="done" className="mt-1 bg-muted" />);
    expect(said().some((line: string) => line.startsWith("[ouro-ui] SubagentThread: ") && line.includes('remove "bg-muted"; SubagentThread sets its own look from the theme'))).toBe(true);
    expect(said().some((line: string) => line.includes("mt-1"))).toBe(false);
  });
});
