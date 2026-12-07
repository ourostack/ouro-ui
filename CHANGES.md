# Changes in this release

- New: Ouro Feel's layout-stability sampler counts `scrollAffordanceMissing`, [an element inside an Ouro component that scrolls with no scrollbar taking room and no affordance marked `data-ouro-scroll-affordance`](scripts/feel-precision.test.mjs "verify:testExists(scripts/feel-precision.test.mjs::scroll affordance: an Ouro element that scrolls with no scrollbar taking room and no drawn affordance is a finding, in Chromium and WebKit)"), so an overlay scrollbar that shows nothing at rest counts as none.
- Sidebar's collapse button now names the sidebar it resizes with `aria-controls`, so the width change it causes is read as that sidebar's own change.
