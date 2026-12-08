import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ReactNode } from "react";
import { AgentChange, AgentChangeTarget, type AgentChangeInfo } from "@/registry/ouro/components/ouro/agent-change/agent-change";
import { OuroProvider } from "@/registry/ouro/lib/ouro/ouro-provider";
import { RadioGroup } from "@/registry/ouro/components/ouro/radio-group/radio-group";
import { Select } from "@/registry/ouro/components/ouro/select/select";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names).

/** A themed panel. It follows the page's scheme (the `.dark` class on the root). */
function Surface({ children }: { children: ReactNode }) {
  return <div style={{ background: "var(--background)", color: "var(--foreground)", padding: 16, display: "grid", gap: 12, maxWidth: 560 }}>{children}</div>;
}

const sizes = [
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
];

const textSize: AgentChangeInfo = { summary: "Text size set to Large", by: "Your agent" };

interface PaneProps {
  /** The receipt the agent left, or null once it is dismissed. */
  initial: AgentChangeInfo | null;
  undoable?: boolean;
  /** Also change Reduce motion, in the same receipt. */
  both?: boolean;
  /** Text size as a list (the default) or as a group of radios. */
  radios?: boolean;
}

/** A settings pane the agent has just written to: Text size (and Reduce motion) already hold their new values. */
function Pane({ initial, undoable = false, both = false, radios = false }: PaneProps) {
  const [change, setChange] = useState<AgentChangeInfo | null>(initial);
  const [size, setSize] = useState<string | null>("large");
  const [reduce, setReduce] = useState(both);
  return (
    <Surface>
      <AgentChange
        change={change}
        onDismiss={() => setChange(null)}
        onUndo={
          undoable
            ? () => {
                setSize("medium");
                setReduce(false);
                setChange(null);
              }
            : undefined
        }
      >
        <div style={{ display: "grid", gap: 12 }}>
          <AgentChangeTarget name="Text size" before="medium" after={size}>
            {(value) =>
              radios ? (
                <RadioGroup legend="Text size" name="text-size" orientation="horizontal" options={sizes} value={value ?? undefined} onValueChange={setSize} />
              ) : (
                <Select label="Text size" options={sizes} value={value} onValueChange={setSize} />
              )
            }
          </AgentChangeTarget>
          <AgentChangeTarget name="Reduce motion" before={false} after={reduce}>
            {(value) => <Switch label="Reduce motion" checked={value} onCheckedChange={setReduce} />}
          </AgentChangeTarget>
        </div>
      </AgentChange>
    </Surface>
  );
}

const meta = {
  title: "Feedback/AgentChange",
  component: AgentChange,
  parameters: { layout: "padded" },
  args: { change: textSize, onDismiss: () => {} },
} satisfies Meta<typeof AgentChange>;
export default meta;

type Story = StoryObj<typeof meta>;

/** The agent set Text size. The line says what and who beside Dismiss; the setting shows Medium, moves to Large, and its row's highlight fades. */
export const Changed: Story = {
  render: () => <Pane initial={textSize} radios />,
};

/** An optional `reason` follows `summary · by`, and is announced with them. */
export const Reason: Story = {
  render: () => <Pane initial={{ ...textSize, reason: "so the page is easier to read" }} />,
};

/** With `onUndo` there is an Undo button, which puts the settings back. Without it there is none. */
export const WithUndo: Story = {
  render: () => <Pane initial={{ ...textSize, id: "text-size-1" }} undoable />,
};

/** One receipt can cover several settings: each changed row replays and fades. */
export const TwoTargetsAtOnce: Story = {
  render: () => <Pane initial={{ summary: "Text size set to Large and Reduce motion turned on", by: "Your agent", targets: ["Text size", "Reduce motion"] }} both />,
};

/** Under reduced motion the new value shows at once and the highlight only fades. */
export const ReducedMotion: Story = {
  render: () => (
    <OuroProvider motion="reduced">
      <Pane initial={textSize} />
    </OuroProvider>
  ),
};

/** A setting in a pane that scrolls: the pane scrolls it into view, and the receipt does not clip it. */
export const NestedPane: Story = {
  render: function Render() {
    const [change, setChange] = useState<AgentChangeInfo | null>({ summary: "Reduce motion turned on", by: "Your agent" });
    const [reduce, setReduce] = useState(true);
    return (
      <Surface>
        <AgentChange change={change} onDismiss={() => setChange(null)}>
          <div style={{ display: "grid", gap: 12, maxHeight: 180, overflowY: "auto", padding: 4 }}>
            <Switch label="Show previews" defaultChecked />
            <Switch label="Play sounds" />
            <Switch label="Keep me signed in" defaultChecked />
            <Switch label="Show tips" />
            <AgentChangeTarget name="Reduce motion" before={false} after={reduce}>
              {(value) => <Switch label="Reduce motion" checked={value} onCheckedChange={setReduce} />}
            </AgentChangeTarget>
          </div>
        </AgentChange>
      </Surface>
    );
  },
};
