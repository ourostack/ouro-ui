# OuroMcpApp

Generated from the source beside it and installed with it, so the two match.

An MCP Apps view for React: a host, such as Claude or ChatGPT, frames it, and it draws the card in your MCP server's latest tool result with Ouro HX. The card is Ouro's composed tree in `structuredContent.ouro` with ComposedSurface, once it passes core's `validateTree` against the catalog, its fields starting from `structuredContent.ouro.data`, or A2UI messages in `structuredContent.a2ui` with `A2UISurface`.

```tsx
import { OuroMcpApp } from "@/components/ouro/mcp-app/ouro-mcp-app";

createRoot(document.getElementById("root")!).render(
  <OuroMcpApp catalog={catalog} handoffUrl={({ action }) => `https://kitchen.example.com/recipes?do=${action}`} />,
);
```

- Use A2UISurface instead when the card is in your own app's screen, not in an MCP host.

Build it into one HTML file with your catalog embedded (`node scripts/mcp-app.mts build`), and serve that as the `ui://` resource.

Props (* is required):
- appInfo: { name: string; version: string } = { name: "Ouro HX card", version: "1.0.0" }. What the view calls itself in `ui/initialize`.
- catalog*: unknown. The app's A2UI catalog, generated from its actions by core's `ouro-a2ui-catalog.mts catalog`. Tool results carry only its id.
- className: string. Layout only: margins, width (`max-w-md`).
- components: ComposedSurfaceProps["components"]. Your app's own components, by the name your catalog declares them under. See ComposedSurface's `components`.
- handoffUrl: ((handoff: A2UIHandoff) => string | undefined). Where a person-only button takes the person: the address of your app's own screen for that action, which the host opens with `ui/open-link`. Without one, or when the host can't open links, the view tells the person where to do it.
- host: McpAppHostLink = the window that framed the view, through `windowHostLink()`. The connection to the host.
- label: A2UISurfaceProps["label"]. The app's own word for an id on a confirm sheet, from its own data, in place of the agent's name. It works for a view you build in code, on an A2UI result; a composed tree's server names its ids when it builds the tree. See A2UISurface's `label`.

```ts
interface A2UIActionMessage {
  version: string;
  action: {
    /** The action's id, which is also its MCP tool's name. */
    name: string;
    surfaceId: string;
    sourceComponentId: string;
    timestamp: string;
    /** The button's label, as the person read it. */
    userMessage: string;
    /** The input the agent prepared, by field name. */
    context: Record<string, unknown>;
    /** That the person pressed it, its consent class, and for a consequential action that the person confirmed. */
    metadata: { extensions: { bot_ouroboros_action: { consent: string; by: "person"; confirmed?: true } } };
  };
}
interface A2UIHandoff {
  action: string;
  how: string;
}
type A2UIProblem = Problem;
interface A2UISurfaceProps {
  /** The app's A2UI catalog, generated from its actions by core's `ouro-a2ui-catalog.mts catalog`. */
  catalog: unknown;
  /** The agent's A2UI messages, in order. The surface shows where they leave it. */
  messages: readonly unknown[];
  /** Which surface to show. @default the first one the messages create */
  surfaceId?: string | undefined;
  /** Runs a pressed read or write button, and a consequential one once the person confirms. Send the message to the agent, or call the action's own tool with `message.action.context`. */
  onAction: (message: A2UIActionMessage) => void | Promise<void>;
  /** A person-only button never runs from composed UI: take the person to your app's own screen for it. */
  onHandoff: (handoff: A2UIHandoff) => void;
  /** The validator's problems, when the messages fail it; the person sees a short alert instead. Hand them to the agent to correct. */
  onProblems?: ((problems: readonly A2UIProblem[]) => void) | undefined;
  /** Names the ids in a confirm sheet's rows from the app's own data, such as a recipe's title for `rcp_lemon_orzo`. */
  label?: ((context: LabelContext) => string | undefined) | undefined;
  /** Your app's own components, by the name your catalog declares them under: a renderer draws its component. See ComposedSurface's `components`. @default {} */
  components?: ComposedSurfaceProps["components"];
  /** Layout only: margins, width (`max-w-md`). */
  className?: string | undefined;
}
interface ComposedHandoff {
  action: string;
  how: string;
}
type ComposedRenderer = (node: ComposedNode, children: ReactNode[]) => ReactNode;
interface ComposedSurfaceProps {
  /** The composed tree to draw: core's `ComposedNode`, its values resolved. Check one you didn't resolve yourself with core's `validateTree` against the app's catalog first; A2UI's resolver already has. */
  tree: ComposedNode;
  /** Runs a pressed read or write button, and a consequential one once the person confirms. */
  onPress: (press: PersonPress, button: ComposedNode) => void | Promise<void>;
  /** A person-only button never runs from composed UI: take the person to your app's own screen for it. */
  onHandoff: (handoff: ComposedHandoff) => void;
  /** The data model the tree's fields start from, such as an MCP tool result's `structuredContent.ouro.data`. A TextField, Checkbox or Select shows what it holds at the field's `value` pointer and writes the person's answer there. @default {} */
  data?: Obj | undefined;
  /** Your app's own components, by the name your catalog declares them under (the actions file's `components` export): a renderer draws its component and may use HX's components. @default {} */
  components?: Readonly<Record<string, ComposedRenderer>> | undefined;
  /** Layout only: margins, width (`max-w-md`). */
  className?: string | undefined;
}
interface McpAppHostLink {
  post: (message: McpAppMessage) => void;
  listen: (onMessage: (message: unknown) => void) => () => void;
}
interface McpAppMessage {
  jsonrpc: "2.0";
  id?: string | number;
  method?: string;
  params?: object;
  result?: object;
  error?: { code: number; message: string; data?: unknown };
}
```
