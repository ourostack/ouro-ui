import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ReactNode } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { ModelPicker, type ModelPickerModels } from "@/registry/ouro/components/ouro/model-picker/model-picker";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names).

const models: ModelPickerModels = [
  {
    label: "Standard",
    models: [
      { value: "auto", name: "Auto", description: "Picks a model for each request", badge: "0.9x" },
      { value: "gpt-6-mini", name: "GPT-6 mini", description: "Fast for everyday tasks", badge: "0x" },
      { value: "claude-haiku-5", name: "Claude Haiku 5", description: "Quick edits and questions", badge: "0.33x" },
    ],
  },
  {
    label: "Premium",
    models: [
      {
        value: "claude-sonnet-5",
        name: "Claude Sonnet 5",
        description: "Best for coding agents",
        badge: "1x",
        efforts: ["low", "medium", "high"],
        defaultEffort: "medium",
        contextWindows: ["200K", "1M"],
      },
      { value: "gpt-6", name: "GPT-6", description: "Deep reasoning on hard problems", badge: "1x", efforts: ["medium", "high", "xhigh"], contextWindows: ["200K"] },
      { value: "claude-opus-5", name: "Claude Opus 5", badge: "Preview", disabledReason: "Needs a Pro plan" },
    ],
  },
];

/** Many models from six providers, each with its mark. */
const manyModels: ModelPickerModels = [
  {
    label: "Standard",
    models: [
      { value: "auto", name: "Auto", provider: "Copilot", description: "Picks a model for each request", badge: "0.9x" },
      { value: "gpt-6-luna", name: "GPT-6 Luna", provider: "OpenAI", description: "Fast for everyday tasks", badge: "0x" },
      { value: "claude-haiku-5-5", name: "Claude Haiku 5.5", provider: "Anthropic", description: "Quick edits and questions", badge: "0.33x" },
      { value: "gemini-3-8-flash", name: "Gemini 3.8 Flash", provider: "Google", badge: "0.33x" },
      { value: "mai-code-2-flash", name: "MAI Code 2 Flash", provider: "Microsoft", badge: "0.25x" },
    ],
  },
  {
    label: "Premium",
    models: [
      { value: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", provider: "Anthropic", description: "Best for coding agents", badge: "1x", efforts: ["low", "medium", "high"], defaultEffort: "medium" },
      { value: "claude-opus-5-5", name: "Claude Opus 5.5", provider: "Anthropic", description: "Hard, long problems", badge: "3x", efforts: ["medium", "high", "max"] },
      { value: "gpt-6-2-sol", name: "GPT-6.2 Sol", provider: "OpenAI", description: "Deep reasoning", badge: "1x", efforts: ["low", "medium", "high", "xhigh"] },
      { value: "gpt-6-2-astra", name: "GPT-6.2 Astra", provider: "OpenAI", badge: "1x" },
      { value: "gemini-4-neon", name: "Gemini 4 Neon", provider: "Google", badge: "1x" },
      { value: "grok-4-7", name: "Grok 4.7", provider: "xAI", badge: "1x" },
      { value: "mai-code-2", name: "MAI Code 2", provider: "Microsoft", badge: "1x" },
      { value: "claude-opus-6", name: "Claude Opus 6", provider: "Anthropic", badge: "Preview", disabledReason: "Needs a Pro plan" },
    ],
  },
];

/** A chat pane's bottom edge, where an agent's compose box sits. */
function Pane({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        background: "var(--background)",
        color: "var(--foreground)",
        display: "grid",
        alignContent: "end",
        gap: 12,
        minHeight: 360,
        maxWidth: 640,
      }}
    >
      {children}
    </div>
  );
}

function AttachIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" width="20" height="20">
      <path d="m15.5 9.5-5.6 5.6a3.5 3.5 0 0 1-5-5l6-6a2.3 2.3 0 0 1 3.3 3.3l-6 6a1.2 1.2 0 0 1-1.7-1.7l5.5-5.5" />
    </svg>
  );
}

const meta = {
  title: "Chat/ModelPicker",
  component: ModelPicker,
  parameters: { layout: "padded" },
  args: { label: "Model", models, defaultValue: "claude-sonnet-5" },
} satisfies Meta<typeof ModelPicker>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Try every prop. */
export const Playground: Story = {};

/** A Copilot compose box: the model picker in the actions row, before attach and Send. Its six models are a short list, with no search. Picking a model puts the caret back in the text. */
export const InComposer: Story = {
  render: function InComposerStory(args) {
    const [model, setModel] = useState("claude-sonnet-5");
    const [effort, setEffort] = useState<string | null>("high");
    const [sent, setSent] = useState<string[]>([]);
    return (
      <Pane>
        {sent.length > 0 && (
          <ol aria-label="Sent" style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 8, justifyItems: "end" }}>
            {sent.map((message, index) => (
              <li key={index} style={{ background: "var(--muted)", borderRadius: "calc(var(--radius) + 4px)", padding: "6px 12px" }}>
                {message}
              </li>
            ))}
          </ol>
        )}
        <Composer
          label="Ask Copilot"
          placeholder="Ask Copilot or type / for commands"
          onSend={(text) => setSent((all) => [...all, `${text} (${model}${effort ? `, ${effort}` : ""})`])}
          actions={
            <>
              <ModelPicker
                {...args}
                value={model}
                effort={effort}
                onValueChange={(next, nextEffort) => {
                  setModel(next);
                  setEffort(nextEffort);
                }}
                onEffortChange={setEffort}
                className="me-auto"
              />
              <Button variant="plain" tone="secondary" aria-label="Attach a file">
                <AttachIcon />
              </Button>
            </>
          }
        />
      </Pane>
    );
  },
};

/** An Autopilot box for a long-running agent: a short list with no headings and a model that can't be chosen today. */
export const InAutopilot: Story = {
  args: {
    label: "Model",
    defaultValue: "gpt-6-mini",
    models: [
      { value: "gpt-6-mini", name: "GPT-6 mini", badge: "0x" },
      { value: "claude-sonnet-5", name: "Claude Sonnet 5", badge: "1x" },
      { value: "claude-opus-5", name: "Claude Opus 5", badge: "Preview", disabledReason: "Not available for Autopilot yet" },
    ],
  },
  render: (args) => (
    <Pane>
      <Composer label="Tell Autopilot what to do" placeholder="Describe a task for Autopilot" onSend={() => {}} actions={<ModelPicker {...args} />} />
    </Pane>
  ),
};

/** A long list from six providers, each with a round mark: from eight models the list has a search at its top, which finds a model by its name, provider or line. */
export const ManyModels: Story = {
  args: { label: "Model", models: manyModels, defaultValue: "claude-sonnet-5-5" },
  render: (args) => (
    <Pane>
      <Composer label="Ask Copilot" placeholder="Ask Copilot or type / for commands" onSend={() => {}} actions={<ModelPicker {...args} />} />
    </Pane>
  ),
};

/** The long list with no effort to choose, so its search is at the top of the first list, which opens at once. */
export const SearchAtOnce: Story = {
  args: {
    label: "Model",
    models: manyModels.map((group) => ("models" in group ? { ...group, models: group.models.map(({ efforts: _efforts, defaultEffort: _defaultEffort, ...model }) => model) } : group)),
    defaultValue: "claude-sonnet-5-5",
  },
  render: (args) => (
    <Pane>
      <Composer label="Ask Copilot" placeholder="Ask Copilot or type / for commands" onSend={() => {}} actions={<ModelPicker {...args} />} />
    </Pane>
  ),
};

/** Models with some marked `more`, which wait under a More models row. */
const moreModels: ModelPickerModels = [
  { value: "auto", name: "Auto", description: "Picks a model for each request", badge: "0.9x" },
  { value: "gpt-6-mini", name: "GPT-6 mini", badge: "0x" },
  { value: "claude-sonnet-5", name: "Claude Sonnet 5", badge: "1x", efforts: ["low", "medium", "high"], defaultEffort: "medium" },
  { value: "claude-haiku-5", name: "Claude Haiku 5", badge: "0.33x", more: true },
  { value: "gpt-6-luna", name: "GPT-6 Luna", badge: "0.5x", more: true },
  { value: "gemini-4-neon", name: "Gemini 4 Neon", badge: "1x", more: true },
];

/** Models with long names and the short ones a narrow button shows. */
const fittingModels: ModelPickerModels = [
  { value: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", shortName: "Sonnet", efforts: ["low", "medium", "high", "xhigh"], defaultEffort: "medium" },
  { value: "gpt-6-2-sol", name: "GPT-6.2 Sol", shortName: "GPT-6.2", efforts: ["low", "medium", "high", "xhigh"], defaultEffort: "xhigh" },
];

/**
 * In narrower and narrower room: the button drops the effort, then steps down to the model's `shortName`, with no word cut short. Screen readers hear the whole name and effort at every width.
 */
export const Fitting: Story = {
  args: { label: "Model", models: fittingModels, defaultValue: "gpt-6-2-sol" },
  render: (args) => (
    <div style={{ display: "grid", gap: 16, color: "var(--foreground)" }}>
      {[300, 240, 180].map((width) => (
        <div key={width} style={{ width, display: "grid", gap: 4 }}>
          <span style={{ fontSize: 12, color: "var(--muted-foreground)" }}>{width} px</span>
          <ModelPicker {...args} label={`Model at ${width} px`} />
        </div>
      ))}
    </div>
  ),
};

/** The models people seldom pick wait under a More models row at the end of the list; a search finds them too. */
export const MoreModels: Story = { args: { label: "Model", models: moreModels, defaultValue: "gpt-6-mini" } };

/** A model with context windows adds a Context window row to the menu, beside Model and Effort. */
export const ContextWindows: Story = { args: { defaultValue: "claude-sonnet-5" } };

/** An app's own line under the list, such as how full the conversation's context window is. */
export const WithFooter: Story = { args: { footer: "~12k of ~200k tokens, estimated" } };

/** Off while a reply streams: the model can be seen but not changed, and the button says why. */
export const Disabled: Story = { args: { disabled: true, disabledReason: "The model can't change while a reply streams" } };

/** Before the models load: the button says Model, stays focusable, and its tooltip says why it is off. */
export const Loading: Story = { args: { models: [], defaultValue: undefined, disabledReason: "Models appear once you're signed in" } };
