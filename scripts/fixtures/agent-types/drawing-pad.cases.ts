import { type AgentCase, notAssignable } from "./shared.ts";

/** The drawing-pad snippets in drawing-pad.snippets.tsx that make mistakes, in file order. */
export const agentCases: AgentCase[] = [
  {
    id: "drawingpad01",
    habit: "onSave, as signature pads have",
    tsc: [notAssignable("(picture: string) => undefined", `{ "Use onDone={(picture) => send(picture)}": never; }`)],
    dev: "<DrawingPad onDone={(picture) => send(picture)} />",
    names: ["tsc", "dev"],
  },
  {
    id: "drawingpad02",
    habit: "onChange, as form fields have",
    tsc: [notAssignable("() => void", `{ "Use onDrawingChange={(drawing) => save(drawing)}": never; }`)],
    dev: "<DrawingPad onDrawingChange={(drawing) => save(drawing)} />",
    names: ["tsc", "dev"],
  },
];

/** Valid drawing-pad snippets: no type error, no development message, and hover on every prop. */
export const validSnippets: string[] = ["drawingpadOk01"];
