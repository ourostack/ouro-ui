# Changes in this release

- New: [`pending` on Toolbar buttons and toggles](registry/ouro/components/ouro/toolbar/toolbar.pending.test.tsx "verify:testExists(registry/ouro/components/ouro/toolbar/toolbar.pending.test.tsx::Toolbar pending > sets aria-busy, dims the control and keeps its name)") draws a control whose press is still on its way dimmed from the theme and sets `aria-busy="true"`, with its name unchanged and its place in the arrow-key row kept, so a call's Mute never looks dead while Teams answers.
- Ouro Feel: inspect bounds, clipping, separators, primary controls and large counts in a page.
- Composer: show the resize separator at rest and clear its drag highlight after release.
- EmojiPicker: measure section headings after search results change.
- SegmentedControl: format large counts compactly and keep the full value in the control's name.
