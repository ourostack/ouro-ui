import { useState, type JSX } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { ImmersiveControls } from "@/registry/ouro/components/ouro/immersive-controls/immersive-controls";

// The live demo at the top of docs/immersive-controls/: the component as an app would use it, with its props, nothing else.

export default function ImmersiveControlsDemo(): JSX.Element {
  const [shown, setShown] = useState(true);
  const [favourite, setFavourite] = useState(false);
  return (
    // The frame is the bars' containing block, so they sit at the frame's edges, not the page's.
    <div className="h-80 w-full max-w-lg overflow-hidden rounded-ouro-xl border border-border" style={{ contain: "layout" }}>
      <ImmersiveControls
        presented={shown}
        className="h-full"
        topLabel="Photo"
        top={
          <Button variant="glass" tone="secondary" onClick={() => setShown(false)}>
            Hide controls
          </Button>
        }
        bottomLabel="Photo actions"
        bottom={
          <Button variant={favourite ? "solid" : "glass"} tone={favourite ? "primary" : "secondary"} aria-pressed={favourite} onClick={() => setFavourite(!favourite)}>
            Favourite
          </Button>
        }
      >
        <button
          type="button"
          aria-label={shown ? "Landscape photo. Hide its controls" : "Landscape photo. Show its controls"}
          className="m-0 block size-full border-0 bg-transparent p-0 outline-ring focus-visible:outline-2"
          style={{ outlineOffset: -4 }}
          onClick={() => setShown(!shown)}
        >
          <svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className="block size-full">
            <rect width="400" height="300" fill="#a9cfe4" />
            <circle cx="300" cy="80" r="30" fill="#fff3c9" />
            <path d="M0 210 90 120l70 70 60-50 180 110v50H0z" fill="#5d8a86" />
            <path d="M0 250q110-50 210-10t190-14v74H0z" fill="#35615f" />
          </svg>
        </button>
      </ImmersiveControls>
    </div>
  );
}
