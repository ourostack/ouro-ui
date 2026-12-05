import { useState, type JSX } from "react";
import { UpdateSurface, type UpdateSurfaceProps } from "@/registry/ouro/components/ouro/update-surface/update-surface";
import { Toaster } from "@/registry/ouro/components/ouro/toast/toaster";
import { announceUpdated } from "@/registry/ouro/lib/ouro/toast";

// The live demo at the top of docs/update-surface/: the component as an app would use it, with its props, nothing else.

export default function UpdateSurfaceDemo(): JSX.Element {
  const [state, setState] = useState<UpdateSurfaceProps["state"]>("updateAvailable");
  return (
    <>
      <UpdateSurface
      state={state}
      appName="Tandem"
      current="1.3.0"
      version="1.4.0"
      presentation={state === "installed" ? "inline" : "prominent"}
      whatsNew={{ version: "1.4.0", text: "Faster startup." }}
      onCheck={() => setState("current")}
      onDownload={() => setState("readyToRelaunch")}
      onRelaunch={() => {
        setState("installed");
        announceUpdated({ appName: "Tandem", version: "1.4.0" });
      }}
      className="max-w-md"
      />
      <Toaster />
    </>
  );
}
