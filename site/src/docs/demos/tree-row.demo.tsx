import { useState, type JSX } from "react";
import { TreeRow } from "@/registry/ouro/components/ouro/tree-row/tree-row";

// The live demo at the top of docs/tree-row/: the component as an app would use it, with its props, nothing else.

export default function TreeRowDemo(): JSX.Element {
  const [open, setOpen] = useState(true);
  const [chosen, setChosen] = useState("general");
  return (
    <div className="max-w-xs">
      <TreeRow label="Builds" expanded={open} onToggle={setOpen} trailing="2 new">
        {["general", "releases"].map((name) => (
          <TreeRow key={name} label={name} selected={chosen === name} onSelect={() => setChosen(name)} />
        ))}
      </TreeRow>
      <TreeRow label="Design" expanded={false} onToggle={() => {}} />
    </div>
  );
}
