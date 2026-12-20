import { useState, type JSX } from "react";
import { BuildChip } from "@/registry/ouro/components/ouro/build-chip/build-chip";

// The live demo at the top of docs/build-chip/: the component as an app would use it, with its props, nothing else.

// Stamped when the demo first draws, not when this file loads, so it says "built 12 min. ago" however long the page has been open.
const stamped = () => [
  { id: "official", label: "Official 1.4.0" },
  { id: "w1", label: "feature/build-chip", builtAt: Date.now() - 12 * 60_000, info: "feature/build-chip at the commit that added the chip", dirty: true },
];

export default function BuildChipDemo(): JSX.Element {
  const [builds] = useState(stamped);
  return <BuildChip builds={builds} current="w1" skew={{ message: "2 commits behind main", fixLabel: "Update", onFix: () => {} }} />;
}
