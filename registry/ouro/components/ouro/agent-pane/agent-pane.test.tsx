import { useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { AgentPane } from "@/registry/ouro/components/ouro/agent-pane/agent-pane";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import type { ConversationListItem } from "@/registry/ouro/components/ouro/conversation-list/conversation-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const threads: ConversationListItem[] = [
  { id: "agent-pane-first", title: "Plan the release", preview: "I will start with the change list." },
  { id: "agent-pane-second", title: "Review the tests", preview: "The browser coverage is ready." },
];

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode, width: number) {
  const host = document.createElement("div");
  Object.assign(host.style, { position: "absolute", top: "0", left: "0", width: `${width}px`, height: "640px" });
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return { host };
}

function Conversation({ selectedThreadId }: { selectedThreadId: string }) {
  const text = selectedThreadId === "agent-pane-first" ? "The release plan." : "The component tests.";
  return <Message key={selectedThreadId} role="assistant" name="Ouro">{text}</Message>;
}

function ControlledPane({ onSend = () => {} }: { onSend?: (text: string) => void }) {
  const [selectedThreadId, setSelectedThreadId] = useState("agent-pane-first");
  return (
    <AgentPane
      label="Ouro assistant"
      threadsLabel="Agent threads"
      threads={threads}
      selectedThreadId={selectedThreadId}
      onThreadSelect={setSelectedThreadId}
      messagesLabel="Conversation with Ouro"
      composerLabel="Message Ouro"
      onSend={(text) => onSend(text)}
    >
      <Conversation selectedThreadId={selectedThreadId} />
    </AgentPane>
  );
}

beforeEach(async () => {
  await page.viewport(1280, 800);
});
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

describe("AgentPane layout", () => {
  it.each([390, 1280])("keeps the picker beside the active conversation at %dpx", async (width) => {
    const { host } = await render(<ControlledPane />, width);
    const pane = host.querySelector<HTMLElement>('[data-ouro="agent-pane"]')!;
    const panels = [...host.querySelectorAll<HTMLElement>('[data-ouro="resizable-panel"]')];
    const headers = [...host.querySelectorAll<HTMLElement>("[data-agent-pane-header]")];
    const messages = host.querySelector<HTMLElement>('[data-ouro="message-list"]')!;
    const composer = host.querySelector<HTMLElement>("[data-agent-pane-composer]")!;
    const picker = host.querySelector<HTMLElement>('[data-ouro="conversation-list"]')!;
    const handle = host.querySelector<HTMLElement>('[role="separator"]')!;

    expect(pane.getAttribute("aria-label")).toBe("Ouro assistant");
    expect(panels).toHaveLength(2);
    expect(panels[0]!.getBoundingClientRect().right).toBeLessThanOrEqual(panels[1]!.getBoundingClientRect().left);
    expect(headers[0]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(picker.getBoundingClientRect().top + 1);
    expect(headers[1]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(messages.getBoundingClientRect().top + 1);
    expect(messages.getBoundingClientRect().bottom).toBeLessThanOrEqual(composer.getBoundingClientRect().top + 1);
    expect(composer.getBoundingClientRect().bottom).toBeLessThanOrEqual(panels[1]!.getBoundingClientRect().bottom + 1);
    // The handle's line is its content box, 1px, inside the padding that holds its hit area and focus ring.
    const handleStyle = getComputedStyle(handle);
    const line = handle.getBoundingClientRect().width - parseFloat(handleStyle.paddingLeft) - parseFloat(handleStyle.paddingRight);
    expect(line).toBe(1);
    expect(panels[1]!.getBoundingClientRect().left - panels[0]!.getBoundingClientRect().right).toBe(1);

    const probe = document.createElement("div");
    probe.style.borderColor = "var(--border)";
    host.append(probe);
    expect(getComputedStyle(handle).backgroundColor).toBe(getComputedStyle(probe).borderColor);
    probe.remove();
  });
});

describe("AgentPane threads", () => {
  it("uses the selected thread's title, its name for content titles, or the pane label when absent", async () => {
    const choices: ConversationListItem[] = [
      { id: "plain", title: "Plain title", name: "Different name" },
      { id: "content", title: <span>Rich title</span>, name: "Accessible name" },
    ];
    for (const [id, title] of [["plain", "Plain title"], ["content", "Accessible name"], ["missing", "Ouro assistant"]] as const) {
      const { host } = await render(
        <AgentPane label="Ouro assistant" threadsLabel="Threads" threads={choices} selectedThreadId={id}
          onThreadSelect={() => {}} messagesLabel="Messages" composerLabel="Reply" onSend={() => {}}>
          <Message role="assistant" name="Ouro">Hello</Message>
        </AgentPane>,
        720,
      );
      expect(host.querySelector('[data-slot="agent-pane-conversation-title"]')?.textContent).toBe(title);
    }
  });

  it("switches the active message and restores each thread's Composer draft", async () => {
    const onSend = vi.fn();
    const { host } = await render(<ControlledPane onSend={onSend} />, 720);
    const first = page.getByRole("button", { name: /Plan the release/ });
    const second = page.getByRole("button", { name: /Review the tests/ });
    const composer = page.getByRole("textbox", { name: "Message Ouro" });

    await expect.element(first).toBeVisible();
    await expect.element(first).toHaveAttribute("aria-current", "true");
    await expect.element(page.getByText("The release plan.")).toBeVisible();
    await userEvent.fill(composer, "Keep the first thread's draft");
    await userEvent.click(second);
    await expect.element(second).toBeVisible();
    await expect.element(second).toHaveAttribute("aria-current", "true");
    await expect.element(page.getByText("The component tests.")).toBeVisible();
    await expect.element(composer).toHaveValue("");
    await userEvent.fill(composer, "Send the test review");
    await userEvent.click(page.getByRole("button", { name: "Send" }));
    expect(onSend.mock.calls[0]?.[0]).toBe("Send the test review");
    await userEvent.click(first);
    await expect.element(composer).toHaveValue("Keep the first thread's draft");
    expect(host.querySelector('[data-ouro-control="conversation-list"][aria-current="true"]')).not.toBeNull();
  });

  describe("AgentPane development messages", () => {
    it.each([
      ["threadId", "threadId is not a prop; the selected thread is selectedThreadId", "<AgentPane selectedThreadId={threadId}>"],
      ["onSelect", "onSelect is not a prop; a thread selection calls onThreadSelect", "<AgentPane onThreadSelect={selectThread}>"],
      ["messages", "messages is not a prop; pass the Message elements as children", "<AgentPane>{messages}</AgentPane>"],
      ["onSendMessage", "onSendMessage is not a prop; the reply callback is onSend", "<AgentPane onSend={sendMessage}>"],
    ])("names the fix for %s", async (prop, problem, fix) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const { host } = await render(
          <AgentPane label="Ouro assistant" threadsLabel="Threads" threads={threads} selectedThreadId={threads[0]!.id}
            onThreadSelect={() => {}} messagesLabel="Messages" composerLabel="Reply" onSend={() => {}}
            {...{ [prop]: "mistake" }}>
            <Message role="assistant" name="Ouro">Hello</Message>
          </AgentPane>,
          720,
        );
        expect(warn).toHaveBeenCalledWith(`[ouro-ui] AgentPane: ${problem}. Fix: ${fix}.`);
        expect(host.querySelector("aside")?.hasAttribute(prop.toLowerCase())).toBe(false);
      } finally {
        warn.mockRestore();
      }
    });

    it("names the fix for an appearance class", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        await render(
          <AgentPane label="Ouro assistant" threadsLabel="Threads" threads={threads} selectedThreadId={threads[0]!.id}
            onThreadSelect={() => {}} messagesLabel="Messages" composerLabel="Reply" onSend={() => {}} className="bg-red-500">
            <Message role="assistant" name="Ouro">Hello</Message>
          </AgentPane>,
          720,
        );
        expect(warn).toHaveBeenCalledWith('[ouro-ui] AgentPane: "bg-red-500" sets appearance, and className is for layout only. Fix: remove "bg-red-500"; AgentPane sets its own look from the theme.');
      } finally {
        warn.mockRestore();
      }
    });
  });

  it("resizes the thread picker from its visible separator with the keyboard", async () => {
    const { host } = await render(<ControlledPane />, 720);
    const handle = host.querySelector<HTMLElement>('[role="separator"][aria-label="Resize Agent threads"]')!;
    const initial = Number(handle.getAttribute("aria-valuenow"));
    handle.focus();
    await userEvent.keyboard("{ArrowRight}");
    const resized = Number(handle.getAttribute("aria-valuenow"));
    expect(resized).toBeGreaterThan(initial);
    expect(host.querySelector('[data-ouro="resizable"]')).not.toBeNull();
  });
});
