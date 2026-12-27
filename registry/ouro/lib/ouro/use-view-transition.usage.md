# useViewTransition

Generated from the source beside it and installed with it, so the two match.

Runs a navigation as a same-document view transition, for a router adapter to call. It uses the browser's `document.startViewTransition` where there is one and motion is not reduced, under `<OuroProvider motion="reduced">` or the device's setting, and swaps the view at once everywhere else. A transition moves no focus and changes no title: the swap does both, as it does without one, so the focus and the announced title are the same either way.

```tsx
import { useViewTransition } from "@/lib/ouro/use-view-transition";

// React Router. app/components/ouro-router-link.tsx:
import type { ComponentProps } from "react";
import { Link } from "react-router";
import type { OuroLinkComponent } from "@/lib/ouro/use-ouro";
import { useViewTransition } from "@/lib/ouro/use-view-transition";

export function OuroRouterLink({ href, ...props }: ComponentProps<OuroLinkComponent>) {
  const { enabled } = useViewTransition();
  return <Link to={href} viewTransition={enabled} {...props} />;
}

// Any router, from code:
const { run } = useViewTransition();
await run(() => navigate("/recipes/42"));
```

Only the element that moves between views (the opened row's avatar or title) takes a `view-transition-name`, since a name repeated across rows makes the browser skip the transition. Keep a transition short, because a press during one lands on its overlay.

Returns `ViewTransitionControls`.

```ts
type ViewSwap = () => void | Promise<void>;
interface ViewTransitionControls {
  /** Whether a navigation may animate: `false` under reduced motion, from the device or `<OuroProvider motion="reduced">`. Pass it to a router's own `viewTransition` prop. */
  enabled: boolean;
  /** Runs `swap` inside a view transition where the browser has them and motion is not reduced; otherwise runs it at once. Resolves when the new view is in the document, not when the animation ends. */
  run: (swap: ViewSwap) => Promise<void>;
}
```
