import { type JSX, useState } from "react";
import { FluidSurface } from "@/registry/ouro/components/ouro/fluid-surface/fluid-surface";
import { Text } from "@/registry/ouro/components/ouro/text/text";
import cook from "@/test/fixtures/a2ui/fluid/cook-peek-resume.json";
import catalog from "@/test/fixtures/a2ui/recipe.catalog.json";

// The live demo at the top of docs/fluid-surface/: core's conformance case cook-peek-resume.json, a cook mode on a
// synthetic recipe. Its steps, timer, peek at the ingredients and way back are the program's, as data; the page adds
// only what an action button would send.

export default function FluidSurfaceDemo(): JSX.Element {
  const [last, setLast] = useState("Cook the recipe a step at a time.");
  return (
    <div className="grid max-w-md gap-3">
      <FluidSurface
        catalog={catalog}
        program={cook.program}
        data={cook.data}
        onPress={({ action, input }) => setLast(`Sent ${action} with ${JSON.stringify(input)}.`)}
        onHandoff={({ how }) => setLast(`Opens the app, to do it ${how}.`)}
      />
      <Text tone="muted" aria-live="polite">
        {last}
      </Text>
    </div>
  );
}
