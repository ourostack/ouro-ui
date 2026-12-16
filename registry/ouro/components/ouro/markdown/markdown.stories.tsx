import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useState, type ReactNode } from "react";
import { Markdown } from "@/registry/ouro/components/ouro/markdown/markdown";
import { ScrollArea } from "@/registry/ouro/components/ouro/scroll-area/scroll-area";
import { ThinkingBlock } from "@/registry/ouro/components/ouro/thinking-block/thinking-block";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names).

/** A themed panel. It follows the page's scheme (the `.dark` class on the root). */
function Surface({ children }: { children: ReactNode }) {
  return (
    <div style={{ background: "var(--background)", ["--ouro-scroller-surface" as string]: "var(--background)", color: "var(--foreground)", padding: 16, display: "grid", gap: 12, maxWidth: 600, fontSize: "0.9375rem" }}>
      {children}
    </div>
  );
}

const reply = `# Three dinners for Thursday

All three take **under 40 minutes**, and two use the oven at *the same temperature*, so you can bake them side by side.

1. Roast squash with feta
2. Leek tart, from the [recipe you saved](https://example.com/recipes/leek-tart)
3. A quick dal
   - rice, lentils and onions are already in the pantry
   - you'll need cumin

| Dinner | Time | Oven |
|:--|--:|:-:|
| Roast squash | 35 min | 200°C |
| Leek tart | 40 min | 200°C |
| Dal | 30 min | no |

> Ana said she'd rather skip mushrooms this week.

To scale the dal for six, run:

\`\`\`sh
recipes scale dal --serves 6
\`\`\`

~~Pasta bake~~ is out: the oven is busy. Use \`recipes list --quick\` for more.`;

const meta = {
  title: "Chat/Markdown",
  component: Markdown,
  parameters: { layout: "padded" },
  args: { children: reply },
  render: (args) => (
    <Surface>
      <Markdown {...args} />
    </Surface>
  ),
} satisfies Meta<typeof Markdown>;
export default meta;

type Story = StoryObj<typeof meta>;

/** A reply with every kind of block: a heading, lists, a table, a quote, code and links. */
export const Playground: Story = {};

/** With `links={false}`, a link shows as its words, for apps whose agent text must stay data. */
export const WithoutLinks: Story = {
  args: { links: false, children: "Saved from [the leek tart recipe](https://example.com/recipes/leek-tart) and https://example.com/dal." },
};

/** What an agent can't do with its text: raw HTML shows as text, an unsafe link stays words, and an image is a link. */
export const Untrusted: Story = {
  args: {
    children: 'Raw <b>HTML</b> and <script>alert("hi")</script> stay text. [This link](javascript:alert(1)) stays words, and ![a photo of the dal](https://example.com/dal.jpg) is a link, never fetched.',
  },
};

/** Your agent's reply streaming in after its thinking: marks and code stay steady until they close. */
export const Streaming: Story = {
  render: function Render() {
    const [length, setLength] = useState(0);
    useEffect(() => {
      if (length >= reply.length) return;
      const timer = setTimeout(() => setLength((current) => Math.min(reply.length, current + 12)), 40);
      return () => clearTimeout(timer);
    }, [length]);
    const streaming = length < reply.length;
    return (
      <Surface>
        <button type="button" data-test-harness="" style={{ justifySelf: "start" }} onClick={() => setLength(0)}>
          Stream again
        </button>
        <ThinkingBlock duration={4}>Planning three dinners that share the oven.</ThinkingBlock>
        <ScrollArea label="Streaming reply" style={{ maxHeight: "min(30rem, 55vh)", border: "1px solid var(--border)" }}>
          <div style={{ padding: 8 }}>
            <Markdown streaming={streaming}>{reply.slice(0, length)}</Markdown>
          </div>
        </ScrollArea>
      </Surface>
    );
  },
};
