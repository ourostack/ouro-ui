import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useState, type ReactNode } from "react";
import { TodoList, type TodoItem } from "@/registry/ouro/components/ouro/todo-list/todo-list";
import { ToolCall } from "@/registry/ouro/components/ouro/tool-call/tool-call";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names).

/** A themed panel. It follows the page's scheme (the `.dark` class on the root). */
function Surface({ children }: { children: ReactNode }) {
  return (
    <div style={{ background: "var(--background)", color: "var(--foreground)", padding: 16, display: "grid", gap: 8, maxWidth: 560 }}>
      {children}
    </div>
  );
}

const plan: TodoItem[] = [
  { id: "1", title: "Read the recipes in the shared folder", status: "done" },
  { id: "2", title: "Pick three weeknight dinners", status: "done" },
  { id: "3", title: "Build the grocery list", status: "in_progress" },
  { id: "4", title: "Check the pantry for what we already have", status: "pending" },
  { id: "5", title: "Book Thursday's delivery", status: "pending" },
];

const meta = {
  title: "Chat/TodoList",
  component: TodoList,
  parameters: { layout: "padded" },
  args: { items: plan },
  render: (args) => (
    <Surface>
      <TodoList {...args} />
    </Surface>
  ),
} satisfies Meta<typeof TodoList>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Under way: open, with the step the agent is on in the foreground. */
export const Playground: Story = {};

/** Every step done: folded to "Plan · 5 of 5", which the person can open again. */
export const Done: Story = {
  args: { items: plan.map((item): TodoItem => ({ ...item, status: "done" })) },
};

/** A long step wraps under its own words, its icon on the first line. */
export const LongStep: Story = {
  args: {
    items: [
      { id: "1", title: "Compare the three dinners' cooking times against Thursday's calendar and the oven's free slots", status: "in_progress" },
      { id: "2", title: "Write it up", status: "pending" },
    ],
  },
};

/** Your agent's turn: the plan stays open while it works, its steps tick off, and it folds once the last is done. */
export const InAConversation: Story = {
  render: function Render() {
    const [step, setStep] = useState(0);
    useEffect(() => {
      if (step >= plan.length) return;
      const timer = setTimeout(() => setStep((current) => current + 1), 1200);
      return () => clearTimeout(timer);
    }, [step]);
    const items = plan.map((item, index) => ({ ...item, status: index < step ? "done" : index === step ? "in_progress" : "pending" }) as TodoItem);
    return (
      <Surface>
        <ToolCall name="Read file" detail="notes/thursday.md" status="done" duration={0.4} />
        <TodoList items={items} />
        <button type="button" data-test-harness="" style={{ justifySelf: "start" }} onClick={() => setStep(0)}>
          Start again
        </button>
      </Surface>
    );
  },
};
