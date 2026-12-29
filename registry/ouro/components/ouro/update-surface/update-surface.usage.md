# UpdateSurface

Generated from the source beside it and installed with it, so the two match.

Shows where an app's update is, and what the person can do about it. A badge names the state, one line says it, and the buttons that fit it sit beneath: Check for updates, Download update, Relaunch to update, and Try again after a failure. It is calm when the app is current and asks to be seen when an update is available or ready. Screen readers hear a change of state politely; `announceUpdated` owns the installed confirmation so it is not announced twice.

```tsx
import { UpdateSurface } from "@/components/ouro/update-surface/update-surface";

<UpdateSurface state="updateAvailable" appName="Tandem" current="1.3" version="1.4" onDownload={download} onCheck={check} />
```

- Use `Porthole` instead for a quiet status spot that shows only when something needs attention, `Alert` for a notice that isn't about updates, and `Progress` for a bar on its own.

| State | Label | Tone | Bar | Meaning | |---|---|---|---|---| | `notChecked` | Not checked | neutral | no | Nothing has been checked yet. | | `checking` | Checking | neutral | indeterminate | Looking for a newer version. | | `current` | Current | success | no | Running the latest version. | | `updateAvailable` | Available | warning | no | A newer version exists; `version` names it. | | `installing` | Installing | neutral | `progress` or indeterminate | Downloading or installing it. | | `readyToRelaunch` | Ready | warning | no | Downloaded; a relaunch finishes it. | | `installed` | Installed | success | no | Updated on this launch; an inline About or settings row. | | `unavailable` | Unavailable | neutral | no | This build can't update itself. | | `failed` | Failed | destructive | no | The check or the update didn't finish, and the line says which when `checking`, `installing` or `readyToRelaunch` came just before (first rendered as `failed`, it names both); `warning` or `message` says why, and Try again checks again. |

Props (* is required):
- appName*: string. The app's name, for the sentences: "Tandem is up to date".
- back: { version: string }. An earlier version the person can go back to; with `onGoBack` it adds the button.
- channel: string. The release channel, shown with the versions.
- checkedAt: string. When the last check happened, already written for the reader ("Checked 9:41 AM").
- className: string. Layout only: margins, width, grid placement. Appearance classes warn in development.
- current: string. The version running now.
- detail: string. More detail under the status line; `message` wins when both are passed.
- labels: Partial<Record<"check" | "retry" | "download" | "relaunch" | "goBack" | "releaseNotes" | "dismiss", string>>. Replaces the words on the buttons, for translation: `{ check: "Nach Updates suchen" }`.
- message: string. Plain words about the state, under the status line ("Downloading from the update server").
- onCheck: (() => void). Runs Check for updates; it is also the retry after `failed`.
- onDismiss: (() => void)
- onDownload: (() => void). Runs Download update, shown while `updateAvailable`.
- onGoBack: (() => void). Runs Go back, shown when `back` is given.
- onOpenRelease: (() => void). Opens the release notes; adds View release notes.
- onRelaunch: (() => void). Runs Relaunch to update, shown while `readyToRelaunch`. Leave it out where the app cannot restart.
- presentation: "inline" | "prominent" | "window" = "inline". `inline` is an About or settings row; `prominent` is a non-modal banner of one line (the state, its detail and the one action to take), leaving the facts, What's New, Go Back and release notes to the others; `window` fills a compact utility window whose height fits the content, for a shell that opens updates in a window of its own. `installed` renders inline even when prominent is requested; use `announceUpdated` after restart.
- progress: number. How far `installing` has got, as a fraction. Leave it out while unknown: the bar is indeterminate. `checking` shows an indeterminate bar.
- ref: Ref<HTMLElement>. Reaches the rendered element.
- state*: "current" | "notChecked" | "checking" | "updateAvailable" | "installing" | "readyToRelaunch" | "installed" | "unavailable" | "failed". Where the update is, by the names of Ouro's release-update model (Swift's `ReleaseUpdateStateKind`): `notChecked`, `checking`, `current`, `updateAvailable`, `installing`, `readyToRelaunch`, `installed`, `unavailable` and `failed`. An unknown name renders `notChecked`.
- version: string. The version on offer: the one available, downloading, ready or just installed.
- warning: string. A problem to draw attention to, in the warning colour; it wins over `message` and `detail`.
- whatsNew: { version?: string | undefined; text: string }. What is new in the version on offer.

# UpdateChit

A compact pill for a header or toolbar that says an update is ready, and opens the `UpdateSurface` where the person acts. It shows for `readyToRelaunch` and `updateAvailable`, and is empty in other states. It is a button that opts out of a window's drag region, and pressing it opens the surface, where the person restarts. Keep it in the app window, outside modals and Sheets: never blur or cover the window or ask for acknowledgement. After restart use `announceUpdated` from `lib/ouro/toast`, not a confirmation card.

```tsx
import { UpdateChit } from "@/components/ouro/update-surface/update-surface";

<UpdateChit state="readyToRelaunch" version="1.4" onOpen={() => setOpen(true)} />
```

- Use `UpdateSurface` instead for the update's whole state, and `Porthole` for a quiet footer spot.

Props (* is required):
- className: string. Layout only: margins, grid placement. Appearance classes warn in development.
- expanded: boolean. Whether the surface it opens is showing, for a chit that opens a popover.
- labels: Partial<Record<"ready" | "available", string>>. Replaces the chit's words, for translation.
- onOpen*: () => void. Opens the `UpdateSurface` in its own compact window, a compact popover anchored to the chit, or an About or settings row, not a Sheet or a bar. Restarting is the person's, in the surface.
- ref: Ref<HTMLButtonElement & HTMLSpanElement>. Reaches the rendered element.
- state*: "current" | "notChecked" | "checking" | "updateAvailable" | "installing" | "readyToRelaunch" | "installed" | "unavailable" | "failed". The update's state, by the names `UpdateSurface` takes. The chit shows for `readyToRelaunch` and `updateAvailable`, and is empty otherwise.
- version: string. The version on offer, written into the chit: "Update 1.4 ready".
