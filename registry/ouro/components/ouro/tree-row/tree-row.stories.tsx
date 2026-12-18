import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { TreeRow } from "@/registry/ouro/components/ouro/tree-row/tree-row";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names).

const meta = {
  title: "Lists/TreeRow",
  component: TreeRow,
  parameters: { layout: "padded" },
  args: { label: "Builds" },
} satisfies Meta<typeof TreeRow>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Try every prop. */
export const Playground: Story = { args: { trailing: "3", selected: false } };

/** A team and its channels: your own face before the name, a count at the end, the rows inside indented under it. */
export const Tree: Story = {
  render: function Render() {
    const [open, setOpen] = useState(true);
    const [chosen, setChosen] = useState("general");
    const face = <span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: 4, background: "var(--accent)" }} />;
    return (
      <div style={{ display: "grid", maxWidth: 320, color: "var(--foreground)" }}>
        <TreeRow label="Builds" face={face} expanded={open} onToggle={setOpen} trailing="2 new">
          {["general", "releases"].map((name) => (
            <TreeRow key={name} label={name} selected={chosen === name} onSelect={() => setChosen(name)} />
          ))}
        </TreeRow>
        <TreeRow label="Design" face={face} expanded={false} onToggle={() => {}} />
      </div>
    );
  },
};
