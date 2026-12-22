# Changes in this release

- New: [`agentChangeAx`](registry/ouro/components/ouro/agent-change/agent-change.test.tsx "verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > declares undo an agent's and dismiss the person's, each on the button that does it)"), AgentChange's agent side: an agent reads the change and why it was made, and undoes it when the person asks. Dismiss stays the person's.
- [`defineComponentAx`](registry/ouro/ax/component.test.mts "verify:testExists(registry/ouro/ax/component.test.mts::an action is agent or person-only, exactly one, and every problem throws one line with its fix)") throws when an action has no summary, or when a summary is empty or runs over one line, and names the fix.
