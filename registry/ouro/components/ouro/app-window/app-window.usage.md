# AppWindow

Generated from the source beside it and installed with it, so the two match.

A live piece of interface framed as an application's window: a title bar with a label (such as the file the demo lives in) and actions at its end, the working content inside, and the Ouro HX components it is built from along its foot. Its edge is a real border, so it holds in forced colours.

```tsx
import { AppWindow } from "@/components/ouro/app-window/app-window";

<AppWindow title="tea.tsx" actions={<Button variant="plain" size="sm">Code</Button>} builtWith={["Checklist", "Button"]}>
  <TeaSteps />
</AppWindow>
```

- Use `Card` instead when the content is a card in your own interface, not a demo of one, and `CodeBlock` instead to show the code rather than the working interface.

Props (* is required):
- actions: ReactNode. At the end of the title bar, such as a Code button that shows the demo's source.
- builtWith: readonly string[]. The Ouro HX components the content is built from, each an outline Badge in a list along the window's foot, after the `builtWithLabel`. With none, the window has no foot.
- builtWithLabel: string = "Built with". The foot's label, which also names its list, for another language.
- children: ReactNode. The live content: the working interface the window frames.
- className: string. Layout only: margins, width (`mt-8`, `max-w-xl`). Appearance classes warn in development.
- inset: boolean = true. Padding round the content. `false` runs the content edge to edge, for a picture, a map or a chart.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- title*: ReactNode. The title bar's label, such as the file the demo lives in (`tea.tsx`): small, muted and monospace, cut short with an ellipsis when the bar is too narrow.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.
