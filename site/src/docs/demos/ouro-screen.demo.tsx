import { useState, type JSX } from "react";
import { OuroScreen } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { Text } from "@/registry/ouro/components/ouro/text/text";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";

const catalog = screenCatalog();
const tree: ComposedNode = {
  id: "add",
  component: "Screen.Button",
  props: { label: "Add to list" },
  children: [],
};

export default function OuroScreenDemo(): JSX.Element {
  const [count, setCount] = useState(0);
  const [problem, setProblem] = useState("");
  return (
    <div className="grid gap-3">
      <OuroScreen catalog={catalog} tree={tree} onEvent={() => { setCount((value) => value + 1); return tree; }} onProblems={(problems) => setProblem(problems.map((p) => p.message).join(" "))} />
      <Text aria-live="polite">{problem || `Added ${count} times.`}</Text>
    </div>
  );
}
