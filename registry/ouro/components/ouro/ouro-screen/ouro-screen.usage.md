# OuroScreen

Generated from the source beside it and installed with it, so the two match.

Preview: draws an app's own screen from core's validated screen tree.

```tsx
import { OuroScreen } from "@/components/ouro/ouro-screen/ouro-screen";

<OuroScreen catalog={catalog} tree={tree} onEvent={handleEvent} onProblems={reportProblems} />
```

- Use `ComposedSurface` instead for a card an agent sends.

A `Screen.Page` fills the window and the document scrolls it, so render it with nothing around it. While it shows, it sets the document's title and `theme-color`. Its `footer` stays at the bottom of the window, above an on-screen keyboard, and comes after the rest of the page when it would leave less than half of the window for that.

Props (* is required):
- catalog*: ScreenCatalog. The screen catalog created by core's `screenCatalog`.
- className: string. Layout classes only.
- components: Readonly<Record<string, ComponentType<OuroScreenPartProps>>>. A React component for each `App.` part used by the tree.
- onError: ((error: unknown) => void | Promise<void>). Receives an error thrown or rejected by `onEvent`, also after the screen has gone. Without it, the error goes to the page's `error` event.
- onEvent*: (event: ScreenEventMessage) => ComposedNode | Promise<ComposedNode>. Handles each accepted event, in order. Publish and return the newest raw tree, even when unchanged. The next event waits for the answer. The answer is drawn at once, and the next event is checked against it, until the app publishes another tree. A tree published before counts as the answer only when it is the one published now, and so does a copy of the tree the handler started from once another was published. Build the answer from the app's newest state after waiting: another older tree cannot be told from a new one. A press that only an earlier tree accepts is refused unless that tree is back by its turn, so publish it at once, not in a slow transition. A press on something `exact` is refused if it changed, or was busy, disabled, covered or gone, while the press waited its turn.
- onProblems*: (problems: TreeProblem[]) => void. Receives the problems of a published tree or an answer that is not drawn. The last good screen stays, and still works.
- tree*: ComposedNode. The app's unmodified screen tree.

```ts
interface OuroScreenPartProps {
  /** The validated, unmodified node. Its `id` is what the part is kept by: while the id is in the tree, the part stays mounted, wherever the tree puts it. */
  node: ComposedNode;
  /** Its already drawn children. Render them once. */
  children: ReactNode;
  /** Send this node's declared event; core checks it before the app hears it, and refuses it once the node has left the tree. */
  emit: (event: string, value?: ScreenEventMessage["value"], origin?: ScreenEventMessage["origin"]) => void;
}
```
