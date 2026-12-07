import { TreeRow } from "@/components/ouro/tree-row/tree-row";

// expect: data-ouro="tree-row"
// expect: Ouro tree row
// expect: Ouro tree row child
export default function TreeRowSection() {
  return (
    <TreeRow label="Ouro tree row" expanded>
      <TreeRow label="Ouro tree row child" />
    </TreeRow>
  );
}
