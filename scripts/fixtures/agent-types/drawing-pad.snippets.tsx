// What agents write with drawing-pad: snippets whose cases are in drawing-pad.cases.ts.
import { DrawingPad } from "@/registry/ouro/components/ouro/drawing-pad/drawing-pad";

export const drawingpad01 = <DrawingPad label="Draw a reaction" onSave={(picture: string) => void picture} />;
export const drawingpad02 = <DrawingPad label="Draw a reaction" onChange={() => {}} />;
export const drawingpadOk01 = <DrawingPad label="Draw a reaction" paper="#f4e6d0" undoLabel="Undo" doneLabel="Send" busy={false} defaultDrawing={{ lines: [], pen: "#1e140e" }} onDrawingChange={(drawing) => void drawing.lines} onDone={(picture) => void picture} />;
