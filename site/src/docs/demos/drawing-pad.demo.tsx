import { useState, type JSX } from "react";
import { DrawingPad } from "@/registry/ouro/components/ouro/drawing-pad/drawing-pad";

export default function DrawingPadDemo(): JSX.Element {
  const [picture, setPicture] = useState<string>();
  return (
    <div className="grid w-72 max-w-full gap-4">
      <DrawingPad label="Draw a reaction" doneLabel="Send" onDone={setPicture} />
      {picture && <img src={picture} alt="What you drew" width={96} height={96} />}
    </div>
  );
}
