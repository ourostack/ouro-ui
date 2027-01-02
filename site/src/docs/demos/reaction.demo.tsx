import { useState, type JSX } from "react";
import { Reaction } from "@/registry/ouro/components/ouro/reaction-ring/reaction";

export default function ReactionDemo(): JSX.Element {
  const [mine, setMine] = useState(false);

  return <Reaction label="Love" emoji="❤️" mine={mine} onPress={() => setMine((current) => !current)} />;
}
