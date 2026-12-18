import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ReactNode } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { ContextMeter } from "@/registry/ouro/components/ouro/context-meter/context-meter";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names).

/** A chat pane's bottom edge, where an agent's compose box sits. */
function Pane({ children }: { children: ReactNode }) {
  return <div style={{ background: "var(--background)", color: "var(--foreground)", display: "grid", alignContent: "end", gap: 12, minHeight: 320, maxWidth: 640 }}>{children}</div>;
}

function AttachIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" width="20" height="20">
      <path d="m15.5 9.5-5.6 5.6a3.5 3.5 0 0 1-5-5l6-6a2.3 2.3 0 0 1 3.3 3.3l-6 6a1.2 1.2 0 0 1-1.7-1.7l5.5-5.5" />
    </svg>
  );
}

const breakdown = [
  { label: "System", tokens: 4000 },
  { label: "Messages", tokens: 30000 },
  { label: "Tools", tokens: 12500 },
  { label: "Files", tokens: 1500 },
];

const meta = {
  title: "Chat/ContextMeter",
  component: ContextMeter,
  parameters: { layout: "padded" },
  args: { used: 48000, limit: 200000, breakdown },
} satisfies Meta<typeof ContextMeter>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Try every prop. */
export const Playground: Story = {};

/** A Copilot compose box: the meter in the actions row, a quiet ring while the conversation has room. */
export const InComposer: Story = {
  render: (args) => (
    <Pane>
      <Composer
        label="Ask Copilot"
        placeholder="Ask Copilot or type / for commands"
        onSend={() => {}}
        actions={
          <>
            <ContextMeter {...args} />
            <Button variant="plain" tone="secondary" aria-label="Attach a file">
              <AttachIcon />
            </Button>
          </>
        }
      />
    </Pane>
  ),
};

/** An Autopilot box late in a long task: the window is nearly full, so the meter shows its percentage in the destructive tone. */
export const NearlyFull: Story = {
  args: { used: 192000, breakdown: [{ label: "Messages", tokens: 150000 }, { label: "Tools", tokens: 42000 }] },
  render: (args) => (
    <Pane>
      <Composer label="Tell Autopilot what to do" placeholder="Describe a task for Autopilot" onSend={() => {}} actions={<ContextMeter {...args} />} />
    </Pane>
  ),
};

/** Past 80%: the warning tone and the percentage. */
export const Filling: Story = { args: { used: 166000 } };

/** Counted from the conversation's length rather than reported by the model: the numbers show with ~. */
export const Estimated: Story = { args: { used: 31000, estimated: true, breakdown: undefined } };
