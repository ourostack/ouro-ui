import type { Meta, StoryObj } from "@storybook/react-vite";
import { SuggestedEdit, SuggestedEdits, SuggestionMark } from "@/registry/ouro/components/ouro/suggested-edit/suggested-edit";

const meta = {
  title: "Chat/SuggestedEdit",
  component: SuggestedEdit,
  parameters: { layout: "padded" },
  args: { by: "Copilot", old: "noon", text: "1 pm", why: "Dana is out until 1 pm on Thursday" },
  render: (args) => (
    <div style={{ maxWidth: 520 }}>
      <SuggestedEdit {...args} />
    </div>
  ),
} satisfies Meta<typeof SuggestedEdit>;
export default meta;

type Story = StoryObj<typeof meta>;

/** One suggestion: who, the change, why, and the person's Accept and Reject. */
export const Playground: Story = {};

/** The words it would put in, with nothing replaced. */
export const Insertion: Story = { args: { old: undefined, text: "Thanks again, ", why: "The reply opens with no greeting" } };

/** A mark for who suggests it, such as an avatar, drawn inside the card before the name. */
export const WithMark: Story = { args: { leading: <span style={{ display: "inline-block", width: 20, height: 20, borderRadius: "50%", background: "currentColor" }} /> } };

/** The words it would take out. */
export const Deletion: Story = { args: { old: "very", text: undefined, why: "Shorter reads better here" } };

/** The person changed those words after it was suggested, so only Reject is offered. */
export const Stale: Story = { args: { stale: true, why: "The big room is booked" } };

/** Three suggestions waiting, under a count a screen reader hears change as each is decided. */
export const List: Story = {
  render: () => (
    <div style={{ maxWidth: 520 }}>
      <SuggestedEdits count={3}>
        <SuggestedEdit by="Copilot" old="noon" text="1 pm" why="Dana is out until 1 pm on Thursday" />
        <SuggestedEdit by="Copilot" text="Thanks again, " why="The reply opens with no greeting" />
        <SuggestedEdit by="Copilot" old="the big room" text="the small room" why="The big room is booked" stale />
      </SuggestedEdits>
    </div>
  ),
};

/** The same change drawn inside the text it would edit. */
export const InText: Story = {
  render: () => (
    <p style={{ color: "var(--foreground)" }}>
      Let's meet <SuggestionMark by="Copilot" old="noon" text="1 pm" /> on Thursday.
    </p>
  ),
};
