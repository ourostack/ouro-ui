import { OuroScreen } from "@/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/lib/ouro/a2ui-core";

const tree: ComposedNode = { id: "add", component: "Screen.Button", props: { label: "ouro screen button" }, children: [] };

async function handleEvent() {
  "use server";
  return tree;
}

async function reportProblems() {
  "use server";
}

// expect: data-ouro="ouro-screen"
// expect: ouro screen button
export default function OuroScreenSection() {
  return <OuroScreen catalog={screenCatalog()} tree={tree} onEvent={handleEvent} onProblems={reportProblems} />;
}
