# Changes in this release

- Fixed: An `Alert` with a description and an action now puts the action at the end of the text's row, one compact band, and wraps it under the text only when the row is too narrow; the `secondary` tone is a quiet tint with a hairline instead of the muted grey slab.
- Changed: Feel corners budgets time-grid/BackgroundEvents at its 3x reading since whole-pixel event edges moved its geometry, a deterministic count, so the check compares it exactly ([test](scripts/corners-known.test.mjs "verify:testExists(scripts/corners-known.test.mjs::a known gap over its budget by one pixel fails, and a story with no budget fails on one pixel)")).
