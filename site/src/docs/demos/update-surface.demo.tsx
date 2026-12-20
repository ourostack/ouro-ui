import { useState, type JSX } from "react";
import { UpdateSurface, type UpdateSurfaceProps } from "@/registry/ouro/components/ouro/update-surface/update-surface";

// The live demo at the top of docs/update-surface/: the component as an app would use it, with its props, nothing else.

export default function UpdateSurfaceDemo(): JSX.Element {
  const [state, setState] = useState<UpdateSurfaceProps["state"]>("updateAvailable");
  // Its own box, as tall as the update: the components index draws this demo in a frame of fixed height, which the
  // update's placement check would otherwise take for a container much taller than itself.
  return (
    <div>
      <UpdateSurface
        state={state}
        appName="Tandem"
        current="1.3.0"
        version="1.4.0"
        presentation={state === "installed" ? "inline" : "prominent"}
        whatsNew={{ version: "1.4.0", text: "Faster startup." }}
        onCheck={() => setState("current")}
        onDownload={() => setState("readyToRelaunch")}
        onRelaunch={() => setState("installed")}
        className="max-w-md"
      />
    </div>
  );
}
