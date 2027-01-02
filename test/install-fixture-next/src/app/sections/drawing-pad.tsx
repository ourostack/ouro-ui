import { DrawingPad } from "@/components/ouro/drawing-pad/drawing-pad";

// expect: aria-label="Ouro drawing"
// expect: aria-label="No lines"
// expect: aria-pressed="true"
// expect: Send drawing
export default function DrawingPadSection() {
  return <DrawingPad label="Ouro drawing" doneLabel="Send drawing" />;
}
