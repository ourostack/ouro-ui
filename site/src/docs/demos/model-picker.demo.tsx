import { useState, type JSX } from "react";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { ModelPicker } from "@/registry/ouro/components/ouro/model-picker/model-picker";

// The live demo at the top of docs/model-picker/: the component as an app would use it, with its props, nothing else.

export default function ModelPickerDemo(): JSX.Element {
  const [model, setModel] = useState("claude-sonnet-5");
  const [effort, setEffort] = useState<string | null>("high");
  return (
    <Composer
      label="Ask your agent"
      placeholder="Ask your agent"
      onSend={() => {}}
      className="max-w-xl"
      actions={
        <ModelPicker
          label="Model"
          value={model}
          onValueChange={(next, nextEffort) => {
            setModel(next);
            setEffort(nextEffort);
          }}
          effort={effort}
          onEffortChange={setEffort}
          models={[
            { label: "Standard", models: [{ value: "gpt-6-mini", name: "GPT-6 mini", description: "Fast for everyday tasks", badge: "0x" }] },
            {
              label: "Premium",
              models: [
                { value: "claude-sonnet-5", name: "Claude Sonnet 5", description: "Best for coding agents", badge: "1x", efforts: ["medium", "high"], defaultEffort: "medium" },
                { value: "claude-opus-5", name: "Claude Opus 5", badge: "Preview", disabledReason: "Needs a Pro plan" },
              ],
            },
          ]}
        />
      }
    />
  );
}
