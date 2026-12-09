// What agents write with model-picker: snippets whose cases are in model-picker.cases.ts.
import { ModelPicker } from "@/registry/ouro/components/ouro/model-picker/model-picker";

const models = [{ value: "gpt-6", name: "GPT-6", badge: "1x", provider: "OpenAI" }];

export const modelPicker01 = <ModelPicker label="Model" models={models} onChange={() => {}} />;
export const modelPicker02 = <ModelPicker label="Model" models={models} model="gpt-6" />;
export const modelPicker03 = <ModelPicker label="Model" models={models} searchable />;
export const modelPicker04 = <ModelPicker label="Model" models={models} showSearch />;
export const modelPicker05 = <ModelPicker label="Model" models={[{ value: "sonnet", name: "Claude Sonnet 5", short: "Sonnet" }]} />;
export const modelPicker06 = <ModelPicker label="Model" models={[{ value: "sonnet", name: "Claude Sonnet 5", abbreviation: "Sonnet" }]} />;
export const modelPickerOk01 = <ModelPicker label="Model" models={[{ label: "Premium", models }]} value="gpt-6" onValueChange={(value) => value.length} effort="high" onEffortChange={(effort) => effort.length} />;
