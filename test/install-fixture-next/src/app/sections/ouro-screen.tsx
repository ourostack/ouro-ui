import { OuroScreenNote } from "../ouro-screen-note";
import { OuroScreen } from "@/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/lib/ouro/a2ui-core";

const catalog = screenCatalog({
  "App.Note": { description: "A note.", props: { children: { description: "What it holds.", type: { kind: "children" } } } },
});
const button: ComposedNode = { id: "add", component: "Screen.Button", props: { label: "ouro screen button" }, children: [] };
const inner: ComposedNode = { id: "inner", component: "App.Note", props: {}, children: [button] };
const tree: ComposedNode = { id: "outer", component: "App.Note", props: {}, children: [inner] };

async function handleEvent() {
  "use server";
  return tree;
}

async function reportProblems() {
  "use server";
}

// expect: data-ouro="ouro-screen"
// expect: ouro screen button
// expect: ouro screen part outer
// expect: ouro screen part inner
export default function OuroScreenSection() {
  return <OuroScreen catalog={catalog} tree={tree} components={{ "App.Note": OuroScreenNote }} onEvent={handleEvent} onProblems={reportProblems} />;
}
