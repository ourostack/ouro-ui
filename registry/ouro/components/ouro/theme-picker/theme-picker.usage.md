# ThemePicker

Generated from the source beside it and installed with it, so the two match.

The look chooser: each look's name in its own heading face and ink, on its own paper, ending in one flat square of its primary, so the name is the specimen. The chosen look has a solid ring in the page's ink. The row is one Tab stop, on the chosen look: the arrow keys, Home and End move focus along it, and a press, Enter or Space chooses. The looks are the options of a listbox, so a screen reader gives their place in the list.

```tsx
import { ThemePicker } from "@/components/ouro/theme-picker/theme-picker";

<ThemePicker presets={[{ name: "pearl", label: "Pearl" }, { name: "abyss", label: "Abyss" }]} presentation="popover" />
```

- Use `ColorSchemeToggle` instead for light and dark, which are not looks, and `useThemePreset` for a chooser of your own.

Props (* is required):
- children: ReactNode. More controls under the looks in the popover, such as a light and dark switch. Only with `presentation="popover"`.
- className: string. Layout only: margins, grid placement (`ms-auto`). Appearance classes warn in development.
- defaultPreset: string. The look before a person chooses one; the first of `presets` unless set.
- describe: boolean = false. Shows the chosen look's name and mood under the wordmarks.
- label: string = "Theme". Names the group for screen readers, and the popover.
- onPreviewChange: ((name: string | null) => void). Called with a look's name while the pointer rests on it or keyboard focus reaches it, and with `null` when it leaves or Escape is pressed, so the app can repaint the page as a preview and put it back. With no `value` the picker previews on `<html>` itself.
- onValueChange: ((name: string, event: MouseEvent<HTMLButtonElement>) => void). Called with the look a person chooses, and the press that chose it.
- presentation: "popover" | "inline" = "inline". `inline` lays the looks out in a row that wraps, for a phone's menu or a settings page; `popover` puts them behind a button that shows the chosen look's wordmark, for a header.
- presets*: readonly ThemePreset[]. The looks to choose from, in order; the first is the default unless `defaultPreset` says otherwise.
- ref: Ref<HTMLDivElement>. Reaches the root.
- size: "md" | "lg" = "md" in a popover, "lg" inline. How big the wordmarks are.
- storageKey: string = "ouro-theme-preset". The `localStorage` key that keeps the choice.
- value: string. The chosen look, when the app keeps it itself; leave it out and the picker keeps it in `localStorage` and sets `data-theme` on `<html>`.

```ts
interface ThemePreset {
  /** The name the picker keeps and reports, and the value of `data-theme` the preset's CSS keys on: `[data-theme="abyss"]`. */
  name: string;
  /** What a person reads and a screen reader announces: "Abyss". The picker sets it in the look's own heading face. */
  label: string;
  /** One line on the look, shown under the wordmarks while it is chosen when `describe` is on. */
  mood?: string | undefined;
  /** The `data-theme` to paint the option with, when it differs from `name` (a look built on another's CSS). @default name */
  theme?: string | undefined;
}
```
