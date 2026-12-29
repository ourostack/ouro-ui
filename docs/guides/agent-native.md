# Ouro UI and Agent-Native, side by side

[Agent-Native](https://github.com/BuilderIO/agent-native) and Ouro UI both start from one declaration of what an app can do, and both let an agent reach it without driving the screen. They are built for different jobs. This page, written by the people who make Ouro UI, says what they do, how they compare, and how to choose. Agent-Native changes quickly, so read its own documentation for its current state: this page cites its files at the commit linked below.

## What they do

**Agent-Native** is an open-source TypeScript framework for building agents that pair autonomous work with a purpose-built UI, and a set of ready-made apps that a person changes by asking an agent or installing a mod.[^an-readme][^an-framework] You define a capability once as an action, with a schema and a `run` function. The agent calls it as a tool and the UI calls it from code, through the same validation, permissions and implementation, and the framework also exposes it over HTTP, MCP, A2A (a protocol agents use to call each other) and a CLI.[^an-framework] You can take the framework, or the actions alone:

- **The framework**, `@agent-native/core`, brings the rest of an agent product: agent chat, authentication and permissions, skills and memory, automations, agent teams and a PostgreSQL backend.[^an-framework]
- **The actions alone**, `@agent-native/actions`, go into an app you already have, such as one on Next.js, Vue, SvelteKit, Express or plain Node.js. They give it typed UI hooks, HTTP endpoints, a CLI, an MCP server and AI SDK tools.[^an-actions]

**Ouro UI** is a design system for an app that has people and agents as users. You declare an action once with `defineAction`, with a consent class of read, write, consequential or person-only, and a generator writes the CLI command, the MCP and WebMCP tools, the web control's props, an App Intent, a SwiftUI `Button(intent:)` and an action that tests can drive, into files you commit. A check fails CI when a generated file drifts from its declaration.[^ouro-actions] Around that declaration sit [Ouro HX](../../README.md), the components people use, in native kits for web, Apple, Windows and Android; [Ouro AX](ax.md), a standard for the interfaces agents use and an [X-ray](ax-conformance.md) that checks any CLI, HTTP API or MCP server against it; and [composed UI](composed-ui.md), where an agent describes a card as validated data that the app draws with its own components.[^ouro-ax][^ouro-composed]

## Capability by capability

A door here is an interface an agent uses instead of a screen, such as a CLI or an MCP server.

| Capability | Agent-Native | Ouro UI |
| --- | --- | --- |
| Building an agent product from the start | Ships the chat, the permissions, the memory, the automations and a PostgreSQL data layer.[^an-framework] | No. It covers your screens and the doors agents use; you bring the backend and the agent. |
| One implementation behind the UI and the agent | You write the `run` function, and its runtime connects each caller to it.[^an-framework] | You write the handler, and bind the generated doors to it on each platform.[^ouro-actions] |
| Existing apps | `@agent-native/actions` mounts beside your existing routes, and you move one feature at a time.[^an-why] | Copy-in source that sits beside the components and agent surfaces you already have ([beside your design system](beside-an-incumbent.md), [adopting the X-ray on an existing app](ax-adopt.md)). |
| Native apps | A native app can call its HTTP endpoints. The actions package lists UI hooks for React, SolidJS, Vue and Svelte, and none for native UI.[^an-actions] | Native kits for Apple, Windows and Android beside web, built around the same action declarations.[^ouro-actions] |
| Asking a person before an action runs | `needsApproval`, off unless you set it, stops an unapproved call, and can depend on the input. It covers UI, HTTP, MCP and CLI calls.[^an-why] In the framework, a direct HTTP call is refused rather than held for approval.[^an-access] | Each action declares a consent class, which does not depend on the input.[^ouro-actions] For a consequential action, the App Intent and composed UI ask the person to confirm. MCP and WebMCP mark the action and leave the asking to the agent's app. The CLI does not ask; an agent can preview with `--dry-run`.[^ouro-actions] |
| Keeping an action from agents | `agentTool: false` hides an action from agents, unless `mcpTool: true` offers it to outside ones. `mcpTool: false` hides it from outside agents only. A hidden action still runs from the UI, HTTP and the CLI.[^an-access] | No agent door offers a person-only action.[^ouro-actions] Each one refuses it, and tells the agent why and how the person can start it.[^ouro-actions] |
| An agent composing the screen | The agent writes HTML that runs in a sandboxed frame with your app's theme, off by default,[^an-generative] or an action returns data that the chat draws as a table, a chart or a React component you register.[^an-chat] | The agent sends a card as data, checked against your app's list of components and drawn with them on each platform.[^ouro-composed] Ouro also [reads A2UI](composed-ui.md). |
| Checking an interface from outside | `doctor` checks the source of an app built on the framework against the framework's own rules.[^an-doctor] | The X-ray checks an existing CLI, HTTP API or MCP server against a published standard, whether Ouro built it or not.[^ouro-ax] |

## When to pick which

- **Starting an agent product, mostly on the web, without a backend or chat yet:** choose Agent-Native's framework. It gives you the chat, the permissions and the data layer; you bring the model, the production database and the hosting.[^an-framework]
- **You have a web app and want its UI and agents to share one typed function:** choose `@agent-native/actions`. Its runtime connects that function to its callers;[^an-why] with Ouro you bind the generated files to your handler yourself.
- **You have native apps too, or want components for the screens as well as doors for agents:** choose Ouro UI. One declaration reaches web, Apple, Windows and Android, with the components that draw it.
- **You want agents to compose cards from a checked list of components, drawn natively on each platform:** choose Ouro's [composed UI](composed-ui.md).[^ouro-composed] If you want the agent free to write any interface, Agent-Native's generated UI is closer.
- **You want to check an existing CLI, HTTP API or MCP server against a published standard:** run the Ouro AX X-ray on it, whichever framework built it. It checks the basics; agents trying real jobs show whether the interface works well.

They can also fit together. An app built on Agent-Native can expose its actions over MCP and HTTP,[^an-framework] with a small, chosen set offered to outside agents by default.[^an-access] Those are kinds of interface the Ouro AX X-ray checks, so a team can use Agent-Native to build and Ouro's checks to verify what it exposes. We have not tried that pairing end to end, and this page does not claim it works unchanged.

## Prior art

Agent-Native also ships a one-declaration action model, as a full framework and as a package on its own. Ouro's action model is a separate design with a different scope, and a team that wants the agent product Agent-Native describes should look there first. In the interviews behind [#2298](https://github.com/ourostack/ouro-ui/issues/2298), AI models choosing tools weighed Ouro UI against Agent-Native.[^interviews] This page answers their question from Agent-Native's own documentation.

[^an-readme]: https://github.com/BuilderIO/agent-native/blob/b4920576a8dc2c6889dde389e9565cba5fe5c996/README.md verify:urlOk(https://github.com/BuilderIO/agent-native/blob/b4920576a8dc2c6889dde389e9565cba5fe5c996/README.md)
[^an-framework]: https://github.com/BuilderIO/agent-native/blob/b4920576a8dc2c6889dde389e9565cba5fe5c996/FRAMEWORK.md verify:urlOk(https://github.com/BuilderIO/agent-native/blob/b4920576a8dc2c6889dde389e9565cba5fe5c996/FRAMEWORK.md)
[^an-actions]: https://github.com/BuilderIO/agent-native/blob/b4920576a8dc2c6889dde389e9565cba5fe5c996/packages/actions/README.md verify:urlOk(https://github.com/BuilderIO/agent-native/blob/b4920576a8dc2c6889dde389e9565cba5fe5c996/packages/actions/README.md)
[^an-why]: https://github.com/BuilderIO/agent-native/blob/b4920576a8dc2c6889dde389e9565cba5fe5c996/packages/core/docs/content/actions-package-why.mdx verify:urlOk(https://github.com/BuilderIO/agent-native/blob/b4920576a8dc2c6889dde389e9565cba5fe5c996/packages/core/docs/content/actions-package-why.mdx)
[^an-access]: https://github.com/BuilderIO/agent-native/blob/b4920576a8dc2c6889dde389e9565cba5fe5c996/packages/core/docs/content/actions-access-control.mdx verify:urlOk(https://github.com/BuilderIO/agent-native/blob/b4920576a8dc2c6889dde389e9565cba5fe5c996/packages/core/docs/content/actions-access-control.mdx)
[^an-generative]: https://github.com/BuilderIO/agent-native/blob/b4920576a8dc2c6889dde389e9565cba5fe5c996/packages/core/docs/content/generative-ui.mdx verify:urlOk(https://github.com/BuilderIO/agent-native/blob/b4920576a8dc2c6889dde389e9565cba5fe5c996/packages/core/docs/content/generative-ui.mdx)
[^an-chat]: https://github.com/BuilderIO/agent-native/blob/b4920576a8dc2c6889dde389e9565cba5fe5c996/packages/core/docs/content/native-chat-ui.mdx verify:urlOk(https://github.com/BuilderIO/agent-native/blob/b4920576a8dc2c6889dde389e9565cba5fe5c996/packages/core/docs/content/native-chat-ui.mdx)
[^an-doctor]: https://github.com/BuilderIO/agent-native/blob/b4920576a8dc2c6889dde389e9565cba5fe5c996/packages/core/docs/content/doctor.mdx verify:urlOk(https://github.com/BuilderIO/agent-native/blob/b4920576a8dc2c6889dde389e9565cba5fe5c996/packages/core/docs/content/doctor.mdx)
[^ouro-actions]: https://github.com/ourostack/ouro-ui-core/blob/723e0b976a5fd9aac37627163fed13ac93ba73e8/docs/guides/actions.md verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/723e0b976a5fd9aac37627163fed13ac93ba73e8/docs/guides/actions.md)
[^ouro-ax]: https://github.com/ourostack/ouro-ui/blob/main/docs/guides/ax.md verify:fileLine(docs/guides/ax.md, /checks any interface against the claims from outside/)
[^ouro-composed]: docs/guides/composed-ui.md verify:fileLine(docs/guides/composed-ui.md, /Every kit draws the tree natively/)
[^interviews]: scripts/model-reviews/findings.json verify:fileLine(scripts/model-reviews/findings.json, /models weighed Agent-Native/)
