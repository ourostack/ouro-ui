import { SuggestedEdit } from "@/components/ouro/suggested-edit/suggested-edit";

// expect: data-ouro="suggested-edit"
// expect: Rendered on the server
export default function SuggestedEditSection() {
  return <SuggestedEdit by="Copilot" old="noon" text="Rendered on the server" />;
}
