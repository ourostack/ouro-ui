import type { Meta, StoryObj } from "@storybook/react-vite";
import { FluidSurface } from "@/registry/ouro/components/ouro/fluid-surface/fluid-surface";
import cook from "@/test/fixtures/a2ui/fluid/cook-peek-resume.json";
import catalog from "@/test/fixtures/a2ui/recipe.catalog.json";

// Core's conformance case cook-peek-resume.json: a cook mode on a synthetic recipe, its program lowered by core and
// drawn with Ouro HX. Next step moves through the recipe, Ingredients peeks at them (search, pick one, and back), and
// back returns to the same step with focus on Ingredients.

const meta = {
  title: "Display/FluidSurface",
  component: FluidSurface,
  parameters: { layout: "padded" },
  args: { catalog, program: cook.program, data: cook.data, onPress: () => {}, onHandoff: () => {}, onProblems: () => {} },
  render: (args) => (
    <div style={{ maxWidth: 420 }}>
      <FluidSurface {...args} />
    </div>
  ),
} satisfies Meta<typeof FluidSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Cook mode: a step at a time, a timer where a step has one, and a peek at the ingredients that comes back to the same step. */
export const CookMode: Story = {};

/** A program core can't lower: the person sees a short alert, and `onProblems` gets the details. */
export const Invalid: Story = {
  args: { program: { fluid: 1, start: "v", views: { v: [{ chart: "/recipe" }] } } },
};
