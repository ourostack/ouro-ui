# SnapPiP

Generated from the source beside it and installed with it, so the two match.

A floating picture inside a container, such as the person's own camera in a call, that they drag and throw into a corner, where it comes to rest, as a phone's picture in picture does. Put it in a positioned container (`relative`); it moves within that container's box.

```tsx
import { SnapPiP } from "@/components/ouro/snap-pip/snap-pip";

<div className="relative min-h-dvh">
  <SpeakerStage />
  <SnapPiP label="Your camera" corner={corner} onCornerChange={setCorner} keepOut={[toolbarRef]}>
    <video ref={selfView} autoPlay muted playsInline className="size-full -scale-x-100 object-cover" />
  </SnapPiP>
</div>
```

- Use `Popover` or `HoverCard` instead for an overlay anchored to a control, `Resizable` for a split layout the person sizes, and `Sheet` for a side panel.

It follows the pointer from the first pixel and lifts while dragged. On release it works out where the throw would coast to (`project`, at scrolling's deceleration of 0.998), picks the corner whose place, clear of the keep-outs, is nearest that point, and springs there from the release speed (response 0.3s; damping 0.8 after a flick, so it overshoots a little, and 1 after a slow drop). Pressing it in flight catches it. While a pointer holds it, a keep-out or the container changing waits for the release, so it never slides out from under the finger. Dragged past the container's edge, it resists more and more (`rubberband`).

Props (* is required):
- aspectRatio: number = 1.6. Width over height, such as a camera's: 1.6 (16:10), or 0.5625 (9:16) for a phone held upright.
- children: ReactNode. The app's content, such as a `<video>` with `className="size-full object-cover"`, which the app renders itself.
- className: string. Layout only. Appearance classes warn in development; style what you put inside it instead.
- collapsed: boolean. Whether the picture is collapsed to a small chip that only shows a button to bring it back, controlled, so a person can clear a face it covers. Pass `onCollapsedChange` too: it shows the Hide button on the picture, and Escape collapses it. The app's content stays mounted.
- collapseLabels: { hide: string; show: string } = { hide: "Hide", show: "Show" } followed by the label, such as "Hide Your camera". The names of the Hide and Show buttons, read as they are. Translate them with the rest of your interface.
- corner: "top-left" | "top-right" | "bottom-left" | "bottom-right". The corner it rests in, controlled. Pass `onCornerChange` too, or a throw comes back to this corner.
- cornerLabels: SnapPiPCornerLabels = { "top-left": "Top left", "top-right": "Top right", "bottom-left": "Bottom left", "bottom-right": "Bottom right" }. The words for each corner, read after its name and announced when it settles in a new one.
- corners: readonly SnapPiPCorner[] = any corner. The corners it may rest in, for a layout that leaves room for the picture in only some of them: `corners={["bottom-right"]}`. A throw lands on the nearest of these, an Option-arrow key moves only between them, and one corner alone works too. Without it, it may rest in any corner. Use `keepOut` instead to keep a corner clear of something while it stays available.
- defaultCollapsed: boolean. Whether it starts collapsed, uncontrolled.
- defaultCorner: "top-left" | "top-right" | "bottom-left" | "bottom-right" = "bottom-right". The corner it starts in, uncontrolled.
- defaultSize: "small" | "large" = "small". The size it starts at, uncontrolled.
- hint: string = "Option-arrow keys to move it" when several corners are allowed. How to move it from the keyboard, read after its name and corner, and shown beside it as a tooltip. Translate it with the rest of your interface. With a single allowed corner the default is an empty string, which hides the tooltip.
- id: string. The picture's id.
- inset: number = 16. How far the corners sit in from the container's edges, and from a keep-out, in px.
- keepOut: readonly SnapPiPKeepOut[]. What the corners keep clear of: rectangles in the container (`{ x, y, width, height }`, px from its top-left corner), or refs to elements, such as a toolbar's band, a captions band or another SnapPiP, measured whenever they or the container resize. A ref is read again after each render and whenever the container's content changes, so an element the app shows or takes away behind the same ref, such as a captions band, counts as soon as it comes or goes. A corner that would overlap one moves just clear of it, toward the middle. An app with a tile grid passes the grid as a keep-out, or a move to a corner lands on a face: the picture does not look for faces. When they change, the picture follows its corner with the spring. When its corner has nowhere left that clears them and `onCollapsedChange` is given, it hides itself instead of sitting on them.
- label*: string. What the picture is: "Your camera". It names it for screen readers, before its corner and the hint.
- onCollapsedChange: ((collapsed: boolean) => void). Called with the new state when the person presses the Hide or Show button, or Escape.
- onCornerChange: ((corner: SnapPiPCorner) => void). Called with the new corner when the person throws or moves it there, so the app can remember it.
- onSizeChange: ((size: SnapPiPSize) => void). Called with the new size when the person double-clicks it or presses Option-Return on it.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- size: "small" | "large". Its size, controlled. Small and large widths follow the container's width: under 900px, 160 and 240; from 900px, a sixth of it (160 to 320) and twice that, up to a third; from 1800px, 288 and 480.

```ts
type SnapPiPCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
type SnapPiPCornerLabels = Record<SnapPiPCorner, string>;
type SnapPiPKeepOut = SnapPiPRect | RefObject<Element | null>;
interface SnapPiPRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
type SnapPiPSize = "small" | "large";
```
