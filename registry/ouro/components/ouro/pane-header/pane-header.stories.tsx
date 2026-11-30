import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { PaneHeader } from "@/registry/ouro/components/ouro/pane-header/pane-header";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names).

const meta = {
  title: "Layout/PaneHeader",
  component: PaneHeader,
  parameters: { layout: "padded" },
  args: {
    title: (
      <Heading level={2} size="lg">
        Calendar
      </Heading>
    ),
    controls: <Button variant="plain" tone="secondary">Today</Button>,
    actions: <Button>New event</Button>,
  },
} satisfies Meta<typeof PaneHeader>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Try every slot. */
export const Playground: Story = {};

/** A pane with its title and nothing else. */
export const TitleOnly: Story = { args: { controls: undefined, actions: undefined } };

/** The header over a pane's content, with the actions pinned to the end of a narrow pane. */
export const InContext: Story = {
  render: (args) => (
    <div style={{ display: "grid", gap: 16, maxWidth: 420, color: "var(--foreground)" }}>
      <PaneHeader {...args} />
      <div style={{ color: "var(--muted-foreground)" }}>The pane's content follows here.</div>
    </div>
  ),
};
