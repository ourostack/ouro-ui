import { useState, type JSX } from "react";
import { ModelPicker } from "@/registry/ouro/components/ouro/model-picker/model-picker";

// The live demo at the top of docs/model-picker/: the component as an app would use it, with its props, nothing else.

export default function ModelPickerDemo(): JSX.Element {
  const [model, setModel] = useState("claude-sonnet-5");
  const [effort, setEffort] = useState<string | null>("high");
  return (
    <ModelPicker
      label="Model"
      value={model}
      effort={effort}
      onValueChange={(next, nextEffort) => {
        setModel(next);
        setEffort(nextEffort);
      }}
      onEffortChange={setEffort}
      models={[
        {
          label: "Standard",
          models: [
            { value: "auto", name: "Auto", provider: "Copilot", description: "Picks a model for each request", badge: "0.9x" },
            { value: "gpt-6-mini", name: "GPT-6 mini", provider: "OpenAI", description: "Fast for everyday tasks", badge: "0x" },
            { value: "claude-haiku-5", name: "Claude Haiku 5", shortName: "Haiku 5", provider: "Anthropic", description: "Quick edits and questions", badge: "0.33x" },
            { value: "gemini-4-flash", name: "Gemini 4 Flash", provider: "Google", badge: "0.33x" },
          ],
        },
        {
          label: "Premium",
          models: [
            { value: "claude-sonnet-5", name: "Claude Sonnet 5", shortName: "Sonnet 5", provider: "Anthropic", description: "Best for coding agents", badge: "1x", efforts: ["medium", "high"], defaultEffort: "medium", contextWindows: ["200K", "1M"] },
            { value: "grok-4", name: "Grok 4", provider: "xAI", badge: "1x" },
            { value: "mai-code-2", name: "MAI Code 2", provider: "Microsoft", badge: "1x" },
            { value: "claude-opus-5", name: "Claude Opus 5", shortName: "Opus 5", provider: "Anthropic", badge: "Preview", disabledReason: "Needs a Pro plan" },
          ],
        },
      ]}
    />
  );
}
