import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ReactNode } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Resizable, ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/registry/ouro/components/ouro/resizable/resizable";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names).

function Frame({ children, height = 240 }: { children: ReactNode; height?: number }) {
  return (
    <div
      style={{
        background: "var(--background)",
        color: "var(--foreground)",
        border: "1px solid var(--border)",
        borderRadius: "calc(var(--radius) + 4px)",
        overflow: "hidden",
        height,
        maxWidth: 560,
      }}
    >
      {children}
    </div>
  );
}

function Pane({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div style={{ padding: 16, display: "grid", gap: 8 }}>
      <strong style={{ fontSize: 14 }}>{title}</strong>
      <span style={{ fontSize: 14, color: "var(--muted-foreground)" }}>{children}</span>
    </div>
  );
}

const meta = {
  title: "Layout/Resizable",
  component: Resizable,
  parameters: { layout: "padded" },
  args: { children: null },
  argTypes: {
    orientation: { control: "inline-radio", options: ["horizontal", "vertical"] },
    children: { control: false },
  },
  render: (args) => (
    <Frame>
      <Resizable {...args}>
        <ResizablePanel label="Ingredients" defaultSize={35} minSize={20}>
          <Pane title="Ingredients">Eggs, tomatoes, peppers, cumin.</Pane>
        </ResizablePanel>
        <ResizablePanel label="Method">
          <Pane title="Method">Soften the peppers, add the tomatoes, then crack in the eggs.</Pane>
        </ResizablePanel>
      </Resizable>
    </Frame>
  ),
} satisfies Meta<typeof Resizable>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Try every prop. */
export const Playground: Story = {};

/** Two panels side by side with a handle between. */
export const SideBySide: Story = {
  parameters: { screenshot: { name: "resizable", forcedColors: true } },
};

/** Three stacked panels. */
export const Stacked: Story = {
  render: () => (
    <Frame height={360}>
      <Resizable orientation="vertical">
        <ResizablePanel label="Photo" defaultSize={50}>
          <Pane title="Photo" />
        </ResizablePanel>
        <ResizablePanel label="Notes">
          <Pane title="Notes" />
        </ResizablePanel>
        <ResizablePanel label="Comments">
          <Pane title="Comments" />
        </ResizablePanel>
      </Resizable>
    </Frame>
  ),
};

/** The parts, for a handle with its own label. */
export const Parts: Story = {
  render: () => (
    <Frame>
      <ResizablePanelGroup>
        <ResizablePanel label="Recipe" defaultSize={60}>
          <Pane title="Recipe" />
        </ResizablePanel>
        <ResizableHandle aria-label="Resize the recipe and the shopping list" />
        <ResizablePanel label="Shopping list">
          <Pane title="Shopping list" />
        </ResizablePanel>
      </ResizablePanelGroup>
    </Frame>
  ),
};

/** A panel whose content is taller than the panel scrolls, and takes focus so a keyboard can scroll it. */
export const LongContent: Story = {
  render: () => (
    <Frame height={160}>
      <Resizable>
        <ResizablePanel label="Method" defaultSize={50}>
          <Pane title="Method">
            Soften the onion and peppers in olive oil over a medium heat for ten minutes. Stir in the garlic, cumin and paprika
            for a minute, then add the tomatoes and simmer until thick. Make four wells, crack an egg into each, cover and cook
            until the whites set. Scatter with feta and parsley, and serve from the pan with warm bread.
          </Pane>
        </ResizablePanel>
        <ResizablePanel label="Notes">
          <Pane title="Notes">Less salt next time.</Pane>
        </ResizablePanel>
      </Resizable>
    </Frame>
  ),
};

/** A side panel that closes: drag its handle, or focus the handle and press Enter, to close the notes. */
export const Collapsible: Story = {
  render: () => (
    <Frame>
      <Resizable>
        <ResizablePanel label="Draft" defaultSize={70} minSize={30}>
          <Pane title="Draft">Soften the peppers, add the tomatoes, then crack in the eggs.</Pane>
        </ResizablePanel>
        <ResizablePanel label="Notes" defaultSize={30} minSize={20} collapsible>
          <Pane title="Notes">Less salt next time.</Pane>
        </ResizablePanel>
      </Resizable>
    </Frame>
  ),
};

/** A sidebar that gives way when the group is narrower than `yieldBelow`, so the list and the message keep their width: narrow the canvas to see Folders go. */
export const YieldBelow: Story = {
  render: () => (
    <Frame>
      <Resizable>
        <ResizablePanel label="Folders" defaultSize={20} minSize={15} yieldBelow={640}>
          <Pane title="Folders">Inbox, Drafts, Sent.</Pane>
        </ResizablePanel>
        <ResizablePanel label="List" defaultSize={30} minSize={20}>
          <Pane title="List">Three messages.</Pane>
        </ResizablePanel>
        <ResizablePanel label="Message">
          <Pane title="Message">Soften the peppers, add the tomatoes, then crack in the eggs.</Pane>
        </ResizablePanel>
      </Resizable>
    </Frame>
  ),
};

/** A list that keeps at least `minPx` of room, however the saved layout or the window squeezes it. */
export const MinPx: Story = {
  render: () => (
    <Frame>
      <Resizable>
        <ResizablePanel label="List" defaultSize={5} minSize={1} minPx={200}>
          <Pane title="List">Three messages.</Pane>
        </ResizablePanel>
        <ResizablePanel label="Message">
          <Pane title="Message">Soften the peppers, add the tomatoes, then crack in the eggs.</Pane>
        </ResizablePanel>
      </Resizable>
    </Frame>
  ),
};

function HideableSidebar() {
  const [hidden, setHidden] = useState(false);
  return (
    <Frame height={300}>
      <Button style={{ margin: 16 }} onClick={() => setHidden(!hidden)}>
        {hidden ? "Show sidebar" : "Hide sidebar"}
      </Button>
      <div style={{ height: 190 }}>
        <Resizable>
          <ResizablePanel label="Sidebar" defaultSize={30} minSize={20} hidden={hidden}>
            <Pane title="Sidebar">Slides out; the stage takes its room.</Pane>
          </ResizablePanel>
          <ResizablePanel label="Stage">
            <Pane title="Stage">Slides after the sidebar, on transforms only.</Pane>
          </ResizablePanel>
        </Resizable>
      </div>
    </Frame>
  );
}

export const HiddenSidebar: Story = { render: () => <HideableSidebar /> };
