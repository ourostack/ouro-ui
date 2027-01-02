# PreviewBar

Generated from the source beside it and installed with it, so the two match.

A bar for trying a change before keeping it: the app shows a proposal live (a theme, a layout, an edit), and the bar says what it is and offers Keep, Throw away and Compare with the original. Compare is a toggle button (`aria-pressed`): a tap switches it on or off, and holding the button, or the Compare key (`c`), shows the original only while it is held. Screen readers use the toggle. A new proposal, a new `label`, is announced politely once and not again on later updates.

```tsx
import { PreviewBar } from "@/components/ouro/preview-bar/preview-bar";

<PreviewBar label="Trying the Ocean theme" seconds={30} onKeep={keep} onDiscard={revert} onCompareChange={showOriginal} />
```

- Use `Alert` instead for a notice with no choice to make, and `Toast` for a message about something already done.

The app owns the proposal: it renders the change, the original while `onCompareChange` says so, and removes the bar.

Props (* is required):
- announcement: string = the label, then "Reverts in N seconds unless you keep it" when there is a countdown. What a screen reader hears for each new proposal.
- className: string. Layout only: margins, width (`mt-6`, `max-w-md`). Appearance classes warn in development.
- compareKey: string | false = "c". The key that shows the original while it is held, from anywhere on the page except a text field. `false` turns the shortcut off.
- compareLabel: string = "Compare". The label of the Compare button, a toggle.
- discardLabel: string = "Throw away". The label of the button that throws the change away.
- keepLabel: string = "Keep". The label of the button that keeps the change.
- label*: string. What the app is showing, in words: "Trying the Ocean theme". It is the bar's name, and what a screen reader hears when a new proposal arrives. A new label is a new proposal.
- onCompareChange*: (comparing: boolean) => void. Called with `true` while the person is comparing, and `false` when they stop: show the original while it is `true`, and the proposal again when it is `false`.
- onDiscard*: () => void. Called when the person throws the change away, presses Escape in the bar, or the countdown ends. The app puts the original back and removes the bar.
- onKeep*: () => void. Called when the person keeps the change. The app makes it permanent and removes the bar.
- seconds: number. Seconds before the change is thrown away, counted down in view and never read aloud. Counting stops while the person compares. Leave it out for a proposal that waits.
