import { ReactionRing } from "@/registry/ouro/components/ouro/reaction-ring/reaction-ring";

export const reactionRingOk = <ReactionRing label="React" reactions={[{ id: "like", label: "Like", emoji: "👍" }]} />;
export const reactionRingOptionsOk = <ReactionRing label="React" closeLabel="Close reactions" open disabled centre="+" reactions={[{ id: "love", label: "Love", emoji: "❤️", picture: "pictures/7f3a.png", paper: "#f4e6d0", mine: true, disabled: true }]} onPress={(id, event) => { void id; void event; }} />;
