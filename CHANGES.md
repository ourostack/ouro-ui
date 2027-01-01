# Changes in this release

- Fixed: the kit's [`resetPointer` drag test](registry/ouro/lib/ouro/testing/commands.test.ts "verify:testExists(registry/ouro/lib/ouro/testing/commands.test.ts::resetPointer ends a native drag Playwright does not know of, so the next presses arrive)") opens its DevTools session before it drags, so it no longer crashes Chromium 158 in apps on Vitest 4. The crash closed the open test pages, and Vitest reported "Browser connection was closed while running tests" under an unrelated file (found by spoonjoy/spoonjoy-v2#1884).
