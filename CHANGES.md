# Changes in this release

- Ouro Feel's `postSettleSnaps` now reports [a box that jumps as a fade ends, even when the page stalled during the fade](scripts/feel-layout-stability.test.mjs "verify:testExists(scripts/feel-layout-stability.test.mjs::post-settle snaps: a bounding-box jump or painted border snap within 150ms after a transition finishes or stabilizes is a finding, and a clean settle, a border handoff or a new click is not, in Chromium and WebKit)"). It used to skip that jump on a busy machine. A stall still excuses a box that a size or transform transition could have moved unseen.
