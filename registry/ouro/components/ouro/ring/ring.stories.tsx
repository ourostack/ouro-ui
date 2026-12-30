import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Ring } from "@/registry/ouro/components/ouro/ring/ring";

const options = [
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
  { value: "family", label: "Family" },
];

const meta = {
  title: "Forms/Ring",
  component: Ring,
  parameters: { layout: "padded" },
  args: { label: "Size", options, defaultValue: "medium" },
} satisfies Meta<typeof Ring>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A size picker: turn the ring or use the arrow keys to choose a size. */
export const SizePicker: Story = {
  parameters: { screenshot: { name: "ring-size-picker" } },
  render: function Render() {
    const [value, setValue] = useState("medium");
    return (
      <div style={{ display: "grid", justifyItems: "center", gap: 12, width: 320 }}>
        <Ring label="Size" options={options} value={value} onValueChange={setValue} />
        <p style={{ margin: 0 }}>Selected size: {options.find((option) => option.value === value)?.label}</p>
      </div>
    );
  },
};

/** Unavailable: it can be reached and read, and it doesn't turn. */
export const Disabled: Story = {
  args: { disabled: true },
  render: (args) => (
    <div style={{ display: "grid", justifyItems: "center", width: 320 }}>
      <Ring {...args} />
    </div>
  ),
};
