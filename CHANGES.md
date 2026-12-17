# Changes in this release

- Composer: [the frame draws its focus outline from its `data-ouro-composer-focused` mark](registry/ouro/components/ouro/composer/composer.frame-focus.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.frame-focus.test.tsx::Composer frame focus ring > draws the frame's ring from its focus mark for either box, with no :has() on the focused box)") rather than Tailwind `has-[…:focus-visible]` classes, so an app's built CSS carries no `:has()` on the focused textarea or editor, which WebKit re-checks as keys are typed.
- Fixed: `useMediaQuery` no longer keeps a Node test process alive (its task-end channel and timer are unref'd), works where `MessageChannel` is missing, and drops its lists when the page's visibility changes.
