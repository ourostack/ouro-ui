# Changes in this release

- Fixed: [the testing kit puts a resized page back to the size its Playwright context gave it](scripts/reset-viewport-page.test.mjs "verify:testExists(scripts/reset-viewport-page.test.mjs::a test that resizes the page is put back to the context's size, not the frame's)"), not to Vitest's frame size (414×896 unless set). An app that passes `page` to `ouroTestProjects` no longer has its page shrunk to the frame after the first test that resizes it (found by spoonjoy/spoonjoy-v2#1074).
