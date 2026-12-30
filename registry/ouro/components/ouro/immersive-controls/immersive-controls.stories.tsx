import { useState, type ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { ImmersiveControls, type ImmersiveControlsBaseProps } from "@/registry/ouro/components/ouro/immersive-controls/immersive-controls";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names).

/** A drawn landscape, standing in for a photo. */
const landscape = (
  <svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true" style={{ display: "block", width: "100%", height: "100%" }}>
    <rect width="400" height="300" fill="#a9cfe4" />
    <circle cx="300" cy="80" r="30" fill="#fff3c9" />
    <path d="M0 210 90 120l70 70 60-50 180 110v50H0z" fill="#5d8a86" />
    <path d="M0 250q110-50 210-10t190-14v74H0z" fill="#35615f" />
  </svg>
);

/** The stories show both bars, so their props are one plain shape rather than the component's pairs. */
type BothBars = ImmersiveControlsBaseProps & { top: ReactNode; topLabel: string; bottom: ReactNode; bottomLabel: string };

const meta: Meta<BothBars> = {
  title: "Layout/ImmersiveControls",
  component: ImmersiveControls,
  parameters: { layout: "fullscreen" },
  args: {
    presented: true,
    topLabel: "Photo",
    top: (
      <>
        <Button variant="glass" tone="secondary">Close</Button>
        <Button variant="glass" tone="secondary">Share</Button>
      </>
    ),
    bottomLabel: "Edit photo",
    bottom: (
      <>
        <Button variant="glass" tone="secondary">Edit</Button>
        <Button variant="glass" tone="secondary">Favourite</Button>
      </>
    ),
    children: landscape,
  },
  argTypes: { top: { control: false }, bottom: { control: false }, children: { control: false } },
  // The frame's own containing block holds the fixed bars, so each story keeps them to itself.
  decorators: [
    (Story) => (
      <div style={{ contain: "layout", height: 480, overflow: "hidden" }}>
        <Story />
      </div>
    ),
  ],
  render: (args) => <ImmersiveControls {...args} className="h-full" />,
};
export default meta;

type Story = StoryObj<BothBars>;

/** Try every prop. */
export const Playground: Story = {};

/** The content alone, as it is after a tap hides the bars. */
export const Hidden: Story = { args: { presented: false } };

/** A photo a person taps to hide the controls and taps again to bring them back. The photo is a button, so a keyboard can too. */
export const InContext: Story = {
  render: function Photo(args) {
    const [shown, setShown] = useState(true);
    return (
      <ImmersiveControls {...args} presented={shown} className="h-full">
        <button
          type="button"
          data-test-harness=""
          aria-label={shown ? "Hide controls" : "Show controls"}
          onClick={() => setShown(!shown)}
          style={{ appearance: "none", border: 0, padding: 0, display: "block", width: "100%", height: "100%", background: "none", outlineOffset: -4 }}
        >
          {landscape}
        </button>
      </ImmersiveControls>
    );
  },
};
