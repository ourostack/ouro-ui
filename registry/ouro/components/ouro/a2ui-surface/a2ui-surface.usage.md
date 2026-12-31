# A2UISurface

Generated from the source beside it and installed with it, so the two match.

An A2UI renderer for React: it shows the card an agent sends as A2UI messages, drawn with Ouro HX and pressed with your app's own actions. It resolves the messages into core's composed tree, draws it as ComposedSurface does, its fields starting from the surface's data model, and sends a press as A2UI's action message, with what the person entered in a field a button's input is bound to. Every button is one of your app's declared actions: read and write run, a consequential one asks the person to confirm what the agent prepared, and a person-only one takes them to your app's own screen.

```tsx
import { A2UISurface } from "@/components/ouro/a2ui-surface/a2ui-surface";

<A2UISurface
  catalog={recipeCatalog}
  messages={messages}
  onAction={(message) => callTool(message.action.name, message.action.context)}
  onHandoff={({ action }) => navigate(`/recipes/${id}?do=${action}`)}
/>
```

- Use ComposedSurface instead for a tree that didn't come as A2UI, and HX's components directly when your own code, not an agent, decides the layout.

Props (* is required):
- catalog*: unknown. The app's A2UI catalog, generated from its actions by core's `ouro-a2ui-catalog.mts catalog`.
- className: string. Layout only: margins, width (`max-w-md`).
- components: ComposedSurfaceProps["components"] = {}. Your app's own components, by the name your catalog declares them under: a renderer draws its component. See ComposedSurface's `components`.
- label: ((context: LabelContext) => string | undefined). Names the ids in a confirm sheet's rows from the app's own data, such as a recipe's title for `rcp_lemon_orzo`. It is asked only for an id field, one whose catalog input has `shownAs`; every other row shows exactly what will be sent. Return undefined to keep the name the agent prepared, or the id. The name wins over what the agent prepared, because the agent's text is the one thing the person can't check. Keep it stable, as `messages` is: a new function on each render resolves the messages again.
- messages*: readonly unknown[]. The agent's A2UI messages, in order. The surface shows where they leave it.
- onAction*: (message: A2UIActionMessage) => void | Promise<void>. Runs a pressed read or write button, and a consequential one once the person confirms. Send the message to the agent, or call the action's own tool with `message.action.context`. Return a promise to show the button loading until it settles.
- onHandoff*: (handoff: A2UIHandoff) => void. A person-only button never runs from composed UI: take the person to your app's own screen for it.
- onProblems: ((problems: readonly A2UIProblem[]) => void). The validator's problems, when the messages fail it; the person sees a short alert instead. Hand them to the agent to correct.
- surfaceId: string = the first one the messages create. Which surface to show.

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
```
