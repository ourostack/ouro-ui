import { type AgentCase, hint } from "./shared.ts";

/** The model-picker snippets in model-picker.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [
  {
    id: "modelPicker01",
    habit: "onChange for the chosen model",
    tsc: [hint("() => void", "Use onValueChange={(value) => setModel(value)}")],
    dev: "<ModelPicker onValueChange={(value) => setModel(value)} />",
    names: ["tsc", "dev"],
  },
  { id: "modelPicker02", habit: "a model prop for the chosen model", tsc: [hint("string", "Use value={model} onValueChange={setModel}")], dev: "<ModelPicker value={model} onValueChange={setModel} />", names: ["tsc", "dev"] },
  {
    id: "modelPicker03",
    habit: "a searchable flag",
    tsc: [hint("boolean", "Use searchFrom={0} to always search, or searchFrom={Infinity} to never")],
    dev: "<ModelPicker searchFrom={0} />",
    names: ["tsc", "dev"],
  },
  {
    id: "modelPicker04",
    habit: "a showSearch flag",
    tsc: [hint("boolean", "Use searchFrom={0} to always search, or searchFrom={Infinity} to never")],
    dev: "<ModelPicker searchFrom={0} />",
    names: ["tsc", "dev"],
  },
];

/** Valid model-picker snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["modelPickerOk01"];
