import type { Meta, StoryObj } from "@storybook/react-vite";
import { useLayoutEffect, useState } from "react";
import { DrawingPad, type DrawingPadDrawing, type DrawingPadProps } from "@/registry/ouro/components/ouro/drawing-pad/drawing-pad";

/** A smiling face in three lines, with a dot for each eye. */
const face: DrawingPadDrawing = {
  pen: "#e0483b",
  lines: [
    { color: "#71421d", points: Array.from({ length: 49 }, (_, i) => ({ x: 0.5 + 0.34 * Math.cos((i * Math.PI) / 24), y: 0.5 + 0.34 * Math.sin((i * Math.PI) / 24) })) },
    { color: "#1e140e", points: [{ x: 0.38, y: 0.42 }] },
    { color: "#1e140e", points: [{ x: 0.62, y: 0.42 }] },
    { color: "#e0483b", points: Array.from({ length: 17 }, (_, i) => ({ x: 0.5 + 0.18 * Math.cos((i * Math.PI) / 16), y: 0.54 + 0.16 * Math.sin((i * Math.PI) / 16) })) },
  ],
};

/** The pad at twice the browser's text size, as somebody who needs it sets it. */
function LargestText(props: DrawingPadProps) {
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    const before = style.fontSize;
    style.fontSize = "200%";
    return () => { style.fontSize = before; };
  }, []);
  return <DrawingPad {...props} />;
}

const meta = {
  title: "Forms/DrawingPad",
  component: DrawingPad,
  parameters: { layout: "padded" },
  args: { label: "Draw a reaction", doneLabel: "Send" },
  decorators: [(Story) => <div style={{ width: 320, maxWidth: "100%" }}>{Story()}</div>],
} satisfies Meta<typeof DrawingPad>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Blank paper: there is nothing to undo or send yet. */
export const Blank: Story = { parameters: { screenshot: { name: "drawing-pad-blank" } } };

/** A drawing on the app's own paper, ready to send. */
export const Drawn: Story = {
  args: { paper: "#f4e6d0", defaultDrawing: face },
  parameters: { screenshot: { name: "drawing-pad-drawn" } },
};

/** What was drawn is on its way: the pad waits, and the lines stay. */
export const Busy: Story = {
  args: { paper: "#f4e6d0", defaultDrawing: face, busy: true },
  parameters: { screenshot: { name: "drawing-pad-busy" } },
};

/** Blank paper at the largest text size: the buttons' words stay whole. */
export const BlankLargestText: Story = { render: (args) => <LargestText {...args} />, parameters: { screenshot: { name: "drawing-pad-blank-largest-text" } } };

/** A drawing at the largest text size. */
export const DrawnLargestText: Story = {
  args: Drawn.args!,
  render: (args) => <LargestText {...args} />,
  parameters: { screenshot: { name: "drawing-pad-drawn-largest-text" } },
};

/** A drawing on its way, at the largest text size. */
export const BusyLargestText: Story = {
  args: Busy.args!,
  render: (args) => <LargestText {...args} />,
  parameters: { screenshot: { name: "drawing-pad-busy-largest-text" } },
};

/** Press Send and see the picture an app gets. */
export const SendAPicture: Story = {
  render: function Render(args) {
    const [picture, setPicture] = useState<string>();
    return (
      <div style={{ display: "grid", gap: 12 }}>
        <DrawingPad {...args} onDone={setPicture} />
        {picture && <img src={picture} alt="What you drew" width={96} height={96} />}
      </div>
    );
  },
};
