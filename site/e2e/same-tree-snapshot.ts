import type { TreeNode } from "../../test/fixtures/same-tree/ouro-same-tree.mts";

const STATES = new Set(["checked", "disabled", "expanded", "pressed", "selected"]);

/** Playwright's ARIA snapshot (indented YAML-like lines) as nodes; its own attributes become states. */
export function parseSnapshot(text: string): TreeNode[] {
  const root: TreeNode[] = [];
  const stack: { indent: number; children: TreeNode[] }[] = [{ indent: -1, children: root }];
  for (const line of text.split("\n")) {
    const m = /^(\s*)- (\w+)(?: "((?:[^"\\]|\\.)*)")?((?: \[[^\]]+\])*):?(?: (.*))?$/.exec(line);
    if (!m) continue;
    const indent = m[1]!.length;
    const states = [...m[4]!.matchAll(/\[(\w+)(?:=([^\]]*))?\]/g)].filter((s) => STATES.has(s[1]!) && s[2] !== "false").map((s) => s[1]!);
    const node: TreeNode = { role: m[2]!, name: m[3] ?? m[5] ?? "", ...(states.length ? { states } : {}) };
    while (stack[stack.length - 1]!.indent >= indent) stack.pop();
    const parent = stack[stack.length - 1]!;
    parent.children.push(node);
    stack.push({ indent, children: ((node as unknown as { children: TreeNode[] }).children = []) });
  }
  const prune = (nodes: TreeNode[]) => nodes.forEach((n) => ((n.children as unknown as TreeNode[]).length ? prune(n.children as unknown as TreeNode[]) : delete (n as unknown as { children?: unknown }).children));
  prune(root);
  return root;
}
