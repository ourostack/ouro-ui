# Lightbox

Generated from the source beside it and installed with it, so the two match.

Thumbnails that open a full-screen image viewer. Use it for proof screenshots, a listing's photos or before-and-after pairs: pressing a thumbnail opens the viewer on that image. It shows the image as large as the screen allows, uncropped, with its title and caption under it and Close beside the position ("2 of 4") at its top. Step through the images with the arrow keys, the Previous and Next buttons, a trackpad or a swipe, and go to the first or the last with Home or End. The position changes as soon as a key or button chooses an image, and is announced politely, once, when the image arrives.

```tsx
import { Lightbox } from "@/components/ouro/lightbox/lightbox";

<Lightbox
  label="Kitchen photos"
  images={[
    { src: "/photos/before.jpg", alt: "The old kitchen, with dark cabinets", title: "Before" },
    { src: "/photos/after.jpg", alt: "The new kitchen, with white cabinets", title: "After", caption: "Six weeks later" },
  ]}
/>
<Lightbox
  label="Kitchen photos"
  images={photos}
  open={open}
  index={index}
  onOpenChange={setOpen}
  onIndexChange={setIndex}
/>
```

- Use `Carousel` instead to show the images in the page one at a time, and `Dialog` when the viewer holds more than images.

For a chat message's pictures, pass `layout="mosaic"`: one frame that shows one picture at its own shape, two side by side, three as one large and two small, and four or more as a 2 by 2 grid with "+N" on the last, at most 25rem wide and 17.5rem tall. Pass `fullScreen` for a viewer that covers the whole screen with no frame. An animated image's `still` frame shows in its thumbnail when the user asks for reduced motion.

Props (* is required):
- closeLabel: string = "Close". The close button's accessible name.
- fit: boolean. The viewer shows the picture alone, as a picture viewer does: as large as fits with a margin, larger than its own size too, with large squircle corners, over the scrim, without a panel behind it. Its controls are one glass group on the picture's top-end corner: Previous, the position and Next, then Close. Its name is kept for screen readers. A press anywhere but on the image, its caption or its controls dismisses it. It zooms from the thumbnail by scaling from the thumbnail's size rather than from 0.9. Use it where the picture is all that should show, as in a chat's photos. With `fullScreen` too, `fit` wins.
- fullScreen: boolean. The viewer covers the whole screen at every width, with no frame around it, rather than sitting in a dialog with the page around it. Use it where pictures are the point, as in a chat's photos. Below an app's `--ouro-inset-top` bar it starts under the bar, as a dialog does.
- images*: readonly LightboxImage[]. The images, in order. The viewer steps through them, and the thumbnails show them in a grid.
- label*: string. Names the viewer for screen readers, with the position ("Kitchen photos, 2 of 4"), and shows at its top, such as "Kitchen photos". With thumbnails it names their list too. It is always required.
- loop: boolean. Next on the last image goes back to the first, and Previous on the first goes to the last.
- nextLabel: string = "Next image". The Next button's accessible name.
- onIndexChange: ((index: number) => void). Called with the image's index when the user moves to another image in the viewer, once per change.
- originalLabel: string = "Open original". The text of the link to an image's `href`.
- positionLabel: string = "{n} of {total}". The position the viewer shows and announces when it changes: `{n}` is the image's number and `{total}` the number of images.
- previousLabel: string = "Previous image". The Previous button's accessible name.
- zoomLabel: string = "Zoom". The zoom button's accessible name. It shows while the image is drawn smaller than its own size, and zooms it to that size, as a double-tap or a pinch does.

And the props of at most one of these; mixing them is a type error.

Controlled. A controlled Lightbox: the viewer alone, which you open from thumbnails you lay out yourself.
- index: number = 0. The image the viewer shows, by its place in `images`. It opens on it, and moves to it when you change it while open; update it in `onIndexChange` to follow the user.
- onOpenChange*: (open: boolean) => void. Called with `false` when the user closes the viewer (Close, Escape, a press outside).
- open*: boolean. Whether the viewer is open. Focus goes back to whatever had it when the viewer opened, unless `returnFocus` gives another element, and the viewer grows from that element. Keep the Lightbox mounted and change `open`: one that mounts already open after a press or a key appears and leaves without its transitions, and says so in development.
- returnFocus: ((index: number) => HTMLElement | null | undefined). Where focus goes as the viewer closes, given the index of the image last shown: return that image's thumbnail in your layout, so the user is back where they were looking. Return nothing to give focus back to what had it when the viewer opened.

With thumbnails. A Lightbox that draws its own thumbnails, which open the viewer.
- className: string. Layout only, for the thumbnails: width and margins (`max-w-2xl`, `mt-6`). Appearance classes warn in development.
- framed: boolean = true. Draw the thumbnails with a hairline frame and rounded corners of their own, as a card around a picture. Pass `false` to draw them edge to edge instead, with no hairline, rounded to match whatever they sit in (through `rounded-ouro-inner`'s `--ouro-fr`/`--ouro-fi`, which a message bubble already sets): use that where the picture is the point, as in a chat message. A forced- colours edge stays either way.
- layout: "grid" | "mosaic" = "grid". How the thumbnails sit. `grid`: as many 4:3 thumbnails in a row as fit. `mosaic`: one frame, as a chat shows the pictures in a message: one picture at its own shape (`width` and `height`), two side by side, three as one large and two small, four or more as a 2 by 2 grid with "+N" on the last; the viewer still steps through them all. The frame is as big as a chat shows pictures: at most 25rem wide and 17.5rem tall, and never wider than its column, so a picture never crowds the words around it; `className` gives it another width (`max-w-none`).

```ts
interface LightboxImage {
  /** The full-size image's address, shown in the viewer. */
  src: string;
  /** Describes the image for screen readers, on its thumbnail and in the viewer. */
  alt: string;
  /** A smaller file for the thumbnail. @default src */
  thumbnail?: string | undefined;
  /** A short title under the image in the viewer, shown as given. */
  title?: ReactNode;
  /** A line under the title in the viewer, shown as given: Lightbox adds nothing to it. */
  caption?: ReactNode;
  /** The original file, or a page about the image: the viewer links to it in a new tab. */
  href?: string | undefined;
  /** The image's own width and height, in any unit. With `layout="mosaic"` and one image, its thumbnail keeps this shape, so the page holds its place before it loads. */
  width?: number | undefined;
  /** The image's own height; see `width`. */
  height?: number | undefined;
  /** A still frame of an animated image (a GIF), which its thumbnail shows instead when the user asks for reduced motion. The viewer still plays the image, since opening it asks to see it. */
  still?: string | undefined;
}
```
