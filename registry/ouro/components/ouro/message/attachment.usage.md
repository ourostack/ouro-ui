# Attachment

Generated from the source beside it and installed with it, so the two match.

A file attached to a chat message, or waiting to be sent with one: an icon for its kind, its name and size, or with `preview` the picture itself. With `href` it is a link that opens or downloads the file; with `onOpen` it opens the file in the app, such as in a `Lightbox`; with `onRemove` it has a remove button, named after the file, for the composer. Long names truncate.

```tsx
import { Attachment } from "@/components/ouro/message/attachment";

<Attachment name="menu.pdf" size={file.size} contentType={file.type} href={file.url} />
<Attachment name={file.name} size={file.size} onRemove={() => remove(file)} />
<Attachment name="crumb.jpg" contentType="image/jpeg" href={file.url} onOpen={() => showInLightbox(file)} />
<Attachment name="crumb.jpg" preview={objectUrl} onRemove={() => remove(file)} />
```

- Use `Link` instead for a link that is not a file, and `Avatar` for a person's picture.

Props (* is required):
- className: string. Layout only: margins, width (`mt-2`). Appearance classes warn in development.
- contentType: string. The file's MIME type (`file.type`). With the name's extension, it picks the icon: "application/pdf" or "menu.pdf" shows a PDF's.
- download: boolean. Downloads the file instead of opening it (the link's `download` attribute). Needs `href`.
- formatSize: ((bytes: number) => string) = "512 B", "2 kB", "1.2 MB", in steps of 1024. Writes `size` for other languages or units.
- href: string. Where the file opens or downloads. With it, the attachment is a link named by the file and its size.
- icon: ReactNode. An icon to show instead of the one for the file's kind, such as the app's own file-type icons.
- kind: "audio" | "code" | "video" | "image" | "sheet" | "doc" | "slides" | "pdf" | "zip" | "file" = from `contentType`, then the name's extension, else "file". The kind of file, for its icon, when the type and the name do not say: a document, a spreadsheet, slides, a PDF, an image, a video, audio, an archive, code, or any other file.
- kindLabel: ((kind: AttachmentKind) => string) = "Document", "Spreadsheet", "Slides", "PDF", "Image", "Video", "Audio", "Archive", "Code", "File". Writes the kind under the name when `size` is not a byte count, for other languages: "Document", "Spreadsheet".
- name*: string. The file's name, as the user sees it: "menu.pdf". Required, so every file has a name.
- onOpen: ((event: MouseEvent<HTMLElement>) => void). Opens the file in the app, for example in a `Lightbox`. Without `href` the attachment is a button that calls it. With `href` it stays a link: a plain click calls it instead of following the link, and a click with a modifier key (a new tab, a new window) or the middle button follows the link as usual.
- onRemove: (() => void). Shows a remove button, which calls this. Use it while composing a message, before it is sent.
- preview: ReactNode. The picture itself, in place of the icon: a square about 56px, an image's `src` (shown with `object-cover`) or any node already sized to fill the square. With `onRemove` its ✕ sits on the picture's corner instead of beside the name. The name and size still read to screen readers, so `onOpen` and `href` still name the control by them. Takes over from `icon` when both are passed.
- ref: Ref<HTMLDivElement>. Reaches the rendered element.
- removeLabel: ((name: string) => string) = (name) => `Remove ${name}`. The remove button's accessible name, for other languages.
- size: number. The file's size in bytes (`file.size`), shown as "1.2 MB".

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.

```ts
type AttachmentKind = "doc" | "sheet" | "slides" | "pdf" | "image" | "video" | "audio" | "zip" | "code" | "file";
```
