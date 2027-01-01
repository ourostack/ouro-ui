import { type AgentCase, hint } from "./shared.ts";

/** The immersive-controls snippets in immersive-controls.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [
  { id: "immersiveControls01", habit: "visible for whether the bars show", tsc: [hint("boolean", "Use <ImmersiveControls presented={shown}>")], dev: "<ImmersiveControls presented={shown}>", names: ["tsc", "dev"] },
  { id: "immersiveControls02", habit: "header for the top bar", tsc: [hint("string", 'Use <ImmersiveControls top={...} topLabel="Photo">')], dev: '<ImmersiveControls top={...} topLabel="Photo">', names: ["tsc", "dev"] },
];

/** Valid immersive-controls snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["immersiveControlsOk01"];
