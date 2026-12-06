# Changes in this release

- Fixed: [A scroll container that becomes a tab stop starts watching its children a frame after they change, so another observer's callback never meets a loop error from it](registry/ouro/lib/ouro/use-keyboard-scrollable.test.tsx "verify:testExists(registry/ouro/lib/ouro/use-keyboard-scrollable.test.tsx::raises no ResizeObserver loop error when a child changes inside another observer's callback)").
