import { createRoot } from "react-dom/client";
import { useFoldPosture, useViewportSize } from "@/registry/ouro/lib/ouro/use-fold-posture";

/** Says the posture for a container as large as the page, and where its fold is. */
function Page() {
  const posture = useFoldPosture(useViewportSize());
  return <output>{"split" in posture ? `${posture.kind} ${JSON.stringify(posture.split.fold)}` : posture.kind}</output>;
}

createRoot(document.body.appendChild(document.createElement("div"))).render(<Page />);
