import { OuroScreen } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";

const catalog = screenCatalog();
const tree: ComposedNode = { id: "save", component: "Screen.Button", props: { label: "Save" }, children: [] };

export const ouroScreenOk01 = <OuroScreen catalog={catalog} tree={tree} onEvent={() => tree} onProblems={() => {}} />;
