import { ModelPicker } from "@/components/ouro/model-picker/model-picker";

// expect: data-ouro="model-picker"
// expect: aria-label="Ouro model, Ouro model picker"
// expect: Ouro model picker
export default function ModelPickerSection() {
  return <ModelPicker label="Ouro model" defaultValue="ouro" models={[{ value: "ouro", name: "Ouro model picker", badge: "1x" }]} />;
}
