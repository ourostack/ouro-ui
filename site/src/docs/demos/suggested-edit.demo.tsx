import { type JSX } from "react";
import { SuggestedEdit } from "@/registry/ouro/components/ouro/suggested-edit/suggested-edit";

// The live demo at the top of docs/suggested-edit/: the component as an app would use it, with its props, nothing else.

export default function SuggestedEditDemo(): JSX.Element {
  return <SuggestedEdit by="Copilot" old="noon" text="1 pm" why="Dana is out until 1 pm on Thursday" className="w-full max-w-md" />;
}
