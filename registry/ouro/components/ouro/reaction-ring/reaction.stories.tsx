import type { Meta, StoryObj } from "@storybook/react-vite";
import { Reaction } from "@/registry/ouro/components/ouro/reaction-ring/reaction";

const meta = {
  title: "Actions/Reaction",
  component: Reaction,
  args: { label: "Fire", emoji: "🔥" },
} satisfies Meta<typeof Reaction>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};
export const Mine: Story = { args: { mine: true } };
