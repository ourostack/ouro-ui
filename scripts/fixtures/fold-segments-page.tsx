import { useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { useFoldPosture } from "@/registry/ouro/lib/ouro/use-fold-posture";

function subscribe(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

/** Says the posture for a container as large as the page, and where its fold is. */
function Page() {
  const width = useSyncExternalStore(subscribe, () => window.innerWidth);
  const height = useSyncExternalStore(subscribe, () => window.innerHeight);
  const posture = useFoldPosture({ width, height });
  return <output>{"split" in posture ? `${posture.kind} ${JSON.stringify(posture.split.fold)}` : posture.kind}</output>;
}

createRoot(document.body.appendChild(document.createElement("div"))).render(<Page />);
