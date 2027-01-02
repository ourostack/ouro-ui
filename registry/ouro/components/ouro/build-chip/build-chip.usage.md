# BuildChip

Generated from the source beside it and installed with it, so the two match.

A compact, neutral chip for the title bar, like Xcode's scheme and activity area: it names the build the window runs ("Official 1.2.3", or a branch name with "+ edits" for local changes not yet in any build), and opens a picker of the official build plus the builds serving now so a person can switch to the official build from the trigger. A `skew` line reads how far behind the current build is and offers its fix, in the same neutral tone as the rest of the chip, since running another build is routine, not an error.

```tsx
import { BuildChip } from "@/components/ouro/build-chip/build-chip";

<BuildChip
  builds={[{ id: "official", label: "Official 1.2.3" }, { id: "w1", label: "feature/x", builtAt: Date.now() - 12 * 60_000, info: buildInfo, dirty: true }]}
  current="w1"
  skew={{ message: "2 commits behind main", fixLabel: "Update", onFix: rebase }}
  onSelect={switchTo}
/>
```

- Use `Badge` instead for a status label with no picker, and `Menu` directly for an actions list that isn't a choice of running builds.

Props (* is required):
- builds*: readonly BuildChipBuild[]. The picker's builds, official first: the official one and the builds serving now.
- className: string. Layout only: margins, placement (`ms-auto`). Appearance classes warn in development.
- current*: string. The id, from `builds`, of the build this window is running.
- labels: BuildChipLabels. The words, for another language.
- onSelect: ((id: string) => void). Called with a build's id when a person chooses it from the picker.
- ref: Ref<HTMLDivElement>. Reaches the root.
- skew: BuildChipSkew. How far behind the official build `current` is, with its fix. Omit it when `current` is the official build.

```ts
interface BuildChipBuild {
  /** Reported to `onSelect`, and matched against `current`. */
  id: string;
  /** What shows in the trigger and the picker: "Official 1.2.3", or a branch name such as "feature/x". A name a person can use, not an id. */
  label: string;
  /** When the build was made, as a `Date.now()` value. The picker reads it as "built 12 min ago", after the page has hydrated. */
  builtAt?: number | undefined;
  /** Developer detail for this build, such as its commit. Kept out of sight: a person copies it with the picker's "Copy build info" item. */
  info?: string | undefined;
  /** Local edits since the build's own commit, not yet in any build. Adds "+ edits" after the label. @default false */
  dirty?: boolean | undefined;
}
interface BuildChipLabels {
  /** Names the picker for screen readers; a sighted person reads it as the trigger's own text. @default "Build" */
  group?: string | undefined;
  /** Appended to a dirty build's label. @default "+ edits" */
  dirty?: string | undefined;
  /** The picker's item that copies the current build's `info`. @default "Copy build info" */
  copyInfo?: string | undefined;
  /** What screen readers hear once `info` is on the clipboard. @default "Copied" */
  copied?: string | undefined;
  /** Says how long ago a build was made; `when` is already worded, like "12 min. ago". @default `built ${when}` */
  built?: ((when: string) => string) | undefined;
}
interface BuildChipSkew {
  /** What's out of step: "2 commits behind main". Shown above the fix, in the chip's neutral tone. */
  message: string;
  /** The fix's label: "Update". */
  fixLabel: string;
  /** Runs the fix a person chooses. The chip does not close itself; `onFix` does, by changing `current`. */
  onFix: (event: MouseEvent<HTMLElement>) => void;
}
type Reported<Result> = Result extends PromiseLike<infer Value> ? Promise<Value> : Result;
```
