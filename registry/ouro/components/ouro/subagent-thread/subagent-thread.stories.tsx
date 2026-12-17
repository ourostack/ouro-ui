import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ReactNode } from "react";
import { PermissionPrompt } from "@/registry/ouro/components/ouro/permission-prompt/permission-prompt";
import { SubagentThread } from "@/registry/ouro/components/ouro/subagent-thread/subagent-thread";
import { ThreadLayout } from "@/registry/ouro/components/ouro/thread-layout/thread-layout";
import { ThreadRail } from "@/registry/ouro/components/ouro/thread-rail/thread-rail";
import { ToolCall } from "@/registry/ouro/components/ouro/tool-call/tool-call";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names).

/** A themed panel. It follows the page's scheme (the `.dark` class on the root). */
function Surface({ children }: { children: ReactNode }) {
  return (
    <div style={{ background: "var(--background)", color: "var(--foreground)", padding: 16, display: "grid", gap: 4, maxWidth: 560 }}>
      {children}
    </div>
  );
}

const meta = {
  title: "Chat/SubagentThread",
  component: SubagentThread,
  parameters: { layout: "padded" },
  args: {
    name: "Research helper",
    task: "Find three weeknight dinners",
    status: "running",
    latest: "Reading recipes/roast.md",
    summary: "Found three, all under 40 minutes.",
    steps: 4,
    duration: 38,
  },
  render: (args) => (
    <Surface>
      <SubagentThread {...args} />
    </Surface>
  ),
} satisfies Meta<typeof SubagentThread>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Try every prop. Open thread calls `onOpen`; your app opens the helper's `ThreadRail` and sets `open`. */
export const Playground: Story = {};

/** Each status: running with what the helper does now, waiting for the person, done with what came of it, and failed. */
export const Statuses: Story = {
  render: () => (
    <Surface>
      <SubagentThread name="Research helper" task="Find three weeknight dinners" status="running" latest="Reading recipes/roast.md" steps={4} duration={38} onOpen={() => {}} />
      <SubagentThread name="Shopping helper" task="Build the grocery list" status="waiting" latest="Asking to add a package" steps={2} duration={12} onOpen={() => {}} />
      <SubagentThread name="Research helper" task="Check the oven temperatures" status="done" summary="All three bake at 200°C." steps={12} duration={64} onOpen={() => {}} />
      <SubagentThread name="Calendar helper" task="Find a free evening" status="failed" summary="Couldn't read the shared calendar." steps={3} duration={9.4} onOpen={() => {}} />
    </Surface>
  ),
};

/** A page of fixed height, as an app gives the layout: the layout takes the page's height. */
function Page({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        height: 520,
        overflow: "hidden",
        background: "var(--background)",
        color: "var(--foreground)",
        border: "1px solid var(--border)",
        borderRadius: "calc(var(--radius) + 4px)",
      }}
    >
      {children}
    </div>
  );
}

/**
 * Your agent's turn with two helpers. Open thread shows a helper's own steps beside the conversation; the shopping
 * helper waits for permission in its thread, and allowing it sets them running again.
 */
export const InAConversation: Story = {
  parameters: { layout: "fullscreen" },
  render: function Render() {
    const [openId, setOpenId] = useState<"research" | "shopping" | null>(null);
    const [allowed, setAllowed] = useState(false);
    const close = () => setOpenId(null);
    return (
      <Page>
        <ThreadLayout
          conversationLabel="Your agent"
          conversation={
            <div style={{ padding: 16, display: "grid", gap: 4, alignContent: "start", overflow: "auto" }}>
              <h2 style={{ margin: 0, fontSize: "1rem", fontFamily: "var(--font-heading, inherit)" }}>Dinner for Thursday</h2>
              <ToolCall name="Read file" detail="notes/thursday.md" status="done" duration={0.4} />
              <SubagentThread
                name="Research helper"
                task="Find three weeknight dinners"
                status="done"
                summary="Found three, all under 40 minutes."
                steps={12}
                duration={64}
                open={openId === "research"}
                controls="research-thread"
                onOpen={() => setOpenId("research")}
              />
              <SubagentThread
                name="Shopping helper"
                task="Build the grocery list"
                status={allowed ? "running" : "waiting"}
                latest={allowed ? "Adding the leeks" : "Asking to add a package"}
                steps={allowed ? 3 : 2}
                duration={12}
                open={openId === "shopping"}
                controls="shopping-thread"
                onOpen={() => setOpenId("shopping")}
              />
            </div>
          }
          thread={
            openId === "research" ? (
              <ThreadRail id="research-thread" label="Research helper's thread" title="Research helper" detail="Find three weeknight dinners" meta="12 steps" onClose={close}>
                <div style={{ padding: 12, display: "grid", gap: 4, alignContent: "start", overflow: "auto" }}>
                  <ToolCall name="Searched recipes" detail="weeknight, under 40 minutes" status="done" duration={2.1} />
                  <ToolCall name="Read file" detail="recipes/roast.md" status="done" duration={0.3} />
                  <ToolCall name="Read file" detail="recipes/leek-tart.md" status="done" duration={0.3} />
                  <p style={{ margin: 0 }}>Found three, all under 40 minutes: roast squash, leek tart and a quick dal.</p>
                </div>
              </ThreadRail>
            ) : openId === "shopping" ? (
              <ThreadRail id="shopping-thread" label="Shopping helper's thread" title="Shopping helper" detail="Build the grocery list" meta="2 steps" onClose={close}>
                <div style={{ padding: 12, display: "grid", gap: 8, alignContent: "start", overflow: "auto" }}>
                  <ToolCall name="Read file" detail="lists/pantry.md" status="done" duration={0.2} />
                  <PermissionPrompt
                    title="Shopping helper wants to run a command"
                    detail="npm install unit-converter"
                    reason="To turn the recipes' grams into cups."
                    risk="low"
                    onAllow={() => setAllowed(true)}
                    onDeny={close}
                    answer={allowed ? { decision: "allowed", by: "you", app: "this app" } : undefined}
                  />
                </div>
              </ThreadRail>
            ) : null
          }
        />
      </Page>
    );
  },
};
