# Resizable

Generated from the source beside it and installed with it, so the two match.

Panels side by side (or stacked) with a draggable handle between each pair: a file list beside an editor, a preview above a console. Each handle is a window splitter for screen readers, named after the panel before it ("Resize Files"), and works with a mouse, touch (a 44px hit area) and the keyboard: the arrow keys, Home, End and Enter. Sizes are percentages; `autoSaveId` keeps the layout across visits.

```tsx
import { Resizable } from "@/components/ouro/resizable/resizable";

<Resizable autoSaveId="editor" className="h-96">
  <ResizablePanel label="Files" defaultSize={25} minSize={15}>
    <FileTree />
  </ResizablePanel>
  <ResizablePanel label="Editor">
    <Editor />
  </ResizablePanel>
</Resizable>
```

- Use a plain grid instead when the user never needs to change the sizes, and `Sheet` for a side panel that opens and closes.

Props (* is required):
- autoSaveId: string. Saves the layout in localStorage under this id and restores it on the next visit, after hydration (the server renders the default sizes). Storage that is unavailable or full is ignored.
- children*: ReactNode. Two or more `ResizablePanel` elements, as direct children. A handle goes between each pair.
- className: string. Layout only: the group fills its container; give it a size (`h-96`) or margins. Appearance classes warn in development.
- handleLabel: string = "Resize {panel}". Each handle's accessible name; `{panel}` is the label of the panel before it.
- holdFirst: boolean = false. With a pair of panels: when the group itself grows or shrinks (a window or neighbouring pane opening or closing), the first panel keeps its width in px and the second takes the change, up to the first's maxSize; a wider group does not raise it to minSize. A drag still sets the percent.
- onLayout: ((sizes: number[]) => void). Called with every panel's size, in percent, when the user finishes a drag or presses a key on a handle.
- orientation: "vertical" | "horizontal" = "horizontal". `horizontal` puts the panels side by side; `vertical` stacks them (give the group a height).

# ResizableHandle

The draggable line between two panels in a `ResizablePanelGroup`, a focusable window splitter (`role="separator"`) for the panel before it. Drag it, or focus it and use the arrow keys (10% a press), Home and End (that panel's smallest and largest size) and Enter (collapse the panel to its smallest size and back; a `collapsible` panel's smallest is 0). It has a 44px hit area on touch screens.

```tsx
import { ResizableHandle } from "@/components/ouro/resizable/resizable";

<ResizableHandle />
<ResizableHandle aria-label="Resize the preview" />
```

- Use `Resizable` instead, which places these for you.

Dragged past the end of its range, the handle follows with resistance and springs back on release.

Props (* is required):
- aria-label: string. This handle's accessible name, in place of the group's `handleLabel` ("Resize Files").

# ResizablePanel

One resizable area of a `Resizable` (or `ResizablePanelGroup`), sized in percent of the group. Its content scrolls when it does not fit. Its focus ring is drawn over the content, so a header that sticks to the top of the panel never hides an edge of it.

```tsx
import { ResizablePanel } from "@/components/ouro/resizable/resizable";

<ResizablePanel label="Files" defaultSize={25} minSize={15}>
  <FileTree />
</ResizablePanel>
```

- Use it only as a direct child of `Resizable` or `ResizablePanelGroup`; a fixed layout needs a plain grid instead.

Props (* is required):
- children: ReactNode. The panel's content. It scrolls when it is larger than the panel.
- className: string. Layout only: padding (`p-4`). Appearance classes warn in development.
- collapsible: boolean = false. Lets a drag or key take the panel all the way to 0, closing it. Below `minSize` it snaps: to 0 at or under half of `minSize`, else to `minSize`.
- defaultSize: number. The starting size, in percent of the group. Panels without one share what is left.
- hidden: boolean. Hides the panel, with its handle, and gives its room to the others: a sidebar's toggle. The panel slides out and back on transforms only (the group lays out once, then the frames are the compositor's), and it stays still under reduced motion.
- id: string. The panel's id, which the handle's `aria-controls` points at. One is made up when you leave it out.
- instant: boolean. Pass it in the render where `hidden` changes because the layout changed (a fold when the room narrows) rather than because the person asked.
- keepsRoom: boolean. With `hidden`: the panel keeps its room while it slides out, and the others reflow once, after it has left, not in the first frame.
- label*: string. Names the panel; the handle after it is called "Resize {label}" for screen readers. It is always required.
- maxSize: number = 100. The largest size a drag or key can give the panel, in percent.
- minPx: number. The room in px the panel keeps along the group's axis: a saved layout or a narrow group leaves it this wide or more, and a drag or key stops at it. Needs the group measured, so a drag's limit applies from the first layout.
- minSize: number = 10. The smallest size a drag or key can give the panel, in percent.
- onHidden: (() => void). With `hidden`: called once the panel is out of view, when its motion out has ended, or at once when it hides without a motion.
- slideDuration: string. How long the panel's slide takes when `hidden` changes, as a CSS time or a token (`var(--ouro-duration-slow)`). Leave it out, or give a value that does not read as a time, and the slide takes `--ouro-duration-column`, as a pane sliding in from an edge does.
- slideEase: string. The easing of that slide, as a CSS easing or a token (`var(--ouro-ease-in-out)`). Leave it out and it is `--ouro-ease-column`.
- slideTravel: string. With `hidden`: the panel settles in from this far, in px or a token (`var(--ouro-…)`), fading in as it comes, and fades out where it is, over the others that have already taken its room, so it stays inside the row's edge and the others take its room at once. A hide or show that interrupts it goes back from where the panel is drawn. Under reduced motion it only fades. Leave it out and the panel slides the whole way past the row's edge.
- yieldBelow: number. The group's length in px (its width, or its height when stacked) under which this panel gives way: it is hidden, its handle goes with it, and the other panels share its room. This panel gives way before another drops under its `minSize`. The panel returns when the group is wide enough again. Leave it out and the panel always shows.

# ResizablePanelGroup

A group of panels with handles you place yourself, shadcn's shape: `ResizablePanel` and `ResizableHandle` elements as direct children.

```tsx
import { ResizablePanelGroup } from "@/components/ouro/resizable/resizable";

<ResizablePanelGroup orientation="vertical" autoSaveId="preview">
  <ResizablePanel label="Preview" defaultSize={60}>…</ResizablePanel>
  <ResizableHandle aria-label="Resize the preview" />
  <ResizablePanel label="Console">…</ResizablePanel>
</ResizablePanelGroup>
```

- Use `Resizable` instead, which puts a handle between each pair of panels for you; reach for this only when a handle needs its own label.

Props (* is required):
- autoSaveId: string. Saves the layout in localStorage under this id and restores it on the next visit, after hydration (the server renders the default sizes). Storage that is unavailable or full is ignored.
- children*: ReactNode. `ResizablePanel` elements with a `ResizableHandle` between each pair, as direct children.
- className: string. Layout only: the group fills its container; give it a size (`h-96`) or margins. Appearance classes warn in development.
- handleLabel: string = "Resize {panel}". Each handle's accessible name; `{panel}` is the label of the panel before it.
- holdFirst: boolean = false. With a pair of panels: when the group itself grows or shrinks (a window or neighbouring pane opening or closing), the first panel keeps its width in px and the second takes the change, up to the first's maxSize; a wider group does not raise it to minSize. A drag still sets the percent.
- onLayout: ((sizes: number[]) => void). Called with every panel's size, in percent, when the user finishes a drag or presses a key on a handle.
- orientation: "vertical" | "horizontal" = "horizontal". `horizontal` puts the panels side by side; `vertical` stacks them (give the group a height).
