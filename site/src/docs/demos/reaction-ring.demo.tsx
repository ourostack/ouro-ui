import { useState, type JSX } from "react";
import { ReactionRing } from "@/registry/ouro/components/ouro/reaction-ring/reaction-ring";

const reactions = [
  { id: "heart", label: "Love", emoji: "❤️" },
  { id: "laugh", label: "Laugh", emoji: "😆" },
  { id: "celebrate", label: "Celebrate", emoji: "🎉" },
  { id: "surprised", label: "Surprised", emoji: "😮" },
];

export default function ReactionRingDemo(): JSX.Element {
  const [selected, setSelected] = useState<string[]>([]);

  return (
    <ReactionRing
      label="React to this message"
      reactions={reactions.map((reaction) => ({ ...reaction, mine: selected.includes(reaction.id) }))}
      onPress={(id) => setSelected((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id])}
    />
  );
}
