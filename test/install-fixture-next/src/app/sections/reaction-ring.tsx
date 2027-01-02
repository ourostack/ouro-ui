import { ReactionRing } from "@/components/ouro/reaction-ring/reaction-ring";

// expect: Ouro reactions
export default function ReactionRingSection() {
  return (
    <ReactionRing
      label="Ouro reactions"
      reactions={[{ id: "like", label: "Ouro like", emoji: "👍" }]}
    />
  );
}
