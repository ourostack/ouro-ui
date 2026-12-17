import { FluidSurface } from "@/components/ouro/fluid-surface/fluid-surface";

const catalog = {
  catalogId: "https://example.com/a2ui/catalog.json",
  components: { Card: {}, Stack: {}, Heading: {}, Text: {} },
};

const program = {
  fluid: 1,
  start: "card",
  state: { step: { index: "/steps" } },
  views: { card: [{ heading: "ouro fluid surface title", level: 2 }, { text: "Step {@step.n} of {@step.count}: {/steps/@step}" }] },
};

const data = { steps: ["Toast the orzo.", "Add the stock."] };

async function runAction() {
  "use server";
}

async function openApp() {
  "use server";
}

// expect: data-ouro="fluid-surface"
// expect: ouro fluid surface title
// expect: Step 1 of 2: Toast the orzo.
export default function FluidSurfaceSection() {
  return <FluidSurface catalog={catalog} program={program} data={data} onPress={runAction} onHandoff={openApp} />;
}
