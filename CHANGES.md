# Changes in this release

- Fix: [AgentChange acts on the current value](registry/ouro/components/ouro/agent-change/agent-change.test.tsx "verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > acts on the current value when only a click presses a %s during the replay, as assistive tech can)") when assistive tech presses a setting with a click alone while its old value is still showing. The press used to be lost.
