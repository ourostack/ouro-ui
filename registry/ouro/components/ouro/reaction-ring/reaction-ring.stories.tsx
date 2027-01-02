import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { ReactionRing, type ReactionItem } from "@/registry/ouro/components/ouro/reaction-ring/reaction-ring";

const choices: ReactionItem[] = [
  { id: "hands", label: "Raised hands", emoji: "🙌" },
  { id: "fire", label: "Fire", emoji: "🔥", mine: true },
  { id: "heart", label: "Heart", emoji: "❤️" },
];

const meta = {
  title: "Actions/ReactionRing",
  component: ReactionRing,
  args: { label: "React", reactions: choices },
} satisfies Meta<typeof ReactionRing>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: function Render() {
    const [mine, setMine] = useState("fire");
    return <ReactionRing label="React" centre={<span aria-hidden="true">✨</span>} reactions={choices.map((item) => ({ ...item, mine: item.id === mine }))} onPress={(id) => setMine(id === mine ? "" : id)} />;
  },
};

export const Open: Story = {
  args: { open: true },
};

