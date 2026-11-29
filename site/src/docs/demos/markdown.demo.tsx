import { type JSX } from "react";
import { Markdown } from "@/registry/ouro/components/ouro/markdown/markdown";

// The live demo at the top of docs/markdown/: the component as an app would use it, with its props, nothing else.

const reply = `### Three dinners for Thursday

All three take **under 40 minutes**, and two share the oven at *200°C*.

1. Roast squash with feta
2. Leek tart, from the [recipe you saved](https://example.com/recipes/leek-tart)
3. A quick dal

| Dinner | Time |
|:--|--:|
| Roast squash | 35 min |
| Leek tart | 40 min |
| Dal | 30 min |

\`\`\`sh
recipes scale dal --serves 6
\`\`\``;

export default function MarkdownDemo(): JSX.Element {
  return (
    <div className="grid w-full max-w-xl gap-3">
      <Markdown headingLevel={2}>{reply}</Markdown>
    </div>
  );
}
