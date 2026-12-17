// What agents write with fluid-surface: snippets whose cases are in fluid-surface.cases.ts.
import { FluidSurface } from "@/registry/ouro/components/ouro/fluid-surface/fluid-surface";

import cook from "@/test/fixtures/a2ui/fluid/cook-peek-resume.json";
import catalog from "@/test/fixtures/a2ui/recipe.catalog.json";

const { program, data } = cook;

export const fluidSurface01 = <FluidSurface catalog={catalog} program={program} data={data} onPress={() => {}} onHandoff={() => {}} state={() => {}} />;
export const fluidSurfaceOk01 = <FluidSurface catalog={catalog} program={program} data={data} onPress={(p) => console.log(p.action)} onHandoff={({ how }) => console.log(how)} onRunChange={(run) => console.log(run.stack)} onProblems={(p) => console.log(p)} className="max-w-md" />;
