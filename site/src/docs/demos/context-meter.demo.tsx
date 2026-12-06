import { type JSX } from "react";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { ContextMeter } from "@/registry/ouro/components/ouro/context-meter/context-meter";

// The live demo at the top of docs/context-meter/: the component as an app would use it, with its props, nothing else.

export default function ContextMeterDemo(): JSX.Element {
  return (
    <Composer
      label="Ask your agent"
      placeholder="Ask your agent"
      onSend={() => {}}
      className="max-w-xl"
      actions={
        <ContextMeter
          used={48000}
          limit={200000}
          breakdown={[
            { label: "System", tokens: 4000 },
            { label: "Messages", tokens: 30000 },
            { label: "Tools", tokens: 12500 },
            { label: "Files", tokens: 1500 },
          ]}
        />
      }
    />
  );
}
