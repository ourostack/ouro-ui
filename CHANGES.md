# Changes in this release

- Composer: the frame's `data-ouro-composer-focused` now names the focused box, `editor` or `text`, and `ouro-base.css` hides the rich frame's ring after a press, or before the first input, by that mark instead of a `:has()` on the focused editor, which WebKit re-checks as keys are typed.
