import { type JSX } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { PaneHeader } from "@/registry/ouro/components/ouro/pane-header/pane-header";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";

// The live demo at the top of docs/pane-header/: the component as an app would use it, with its props, nothing else.

export default function PaneHeaderDemo(): JSX.Element {
  return (
    <PaneHeader
      title={
        <Heading level={2} size="lg">
          Calendar
        </Heading>
      }
      controls={
        <Button variant="plain" tone="secondary">
          Today
        </Button>
      }
      actions={<Button>New event</Button>}
      className="max-w-md"
    />
  );
}
