# Changes in this release

- Composer: the field rules that look for a focused input as a child or grandchild no longer list the Composer's frame, whose text box is deeper and never matched them, so the page's CSS carries no `:has()` on a focused input for it ([test](registry/ouro/components/ouro/composer/composer.frame-focus.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.frame-focus.test.tsx::Composer frame focus rules > leaves the frame out of the rules that look for a focused input as its child or grandchild, which its text box never is)")).
- Fixed: X-ray now draws a plain frame when the engine reports a blank corner radius, as a DOM test without layout does.
- Fixed: `dateFormatter` (`lib/ouro/intl-cache.ts`) now keys implicit-timezone formatters on the runtime's ambient timezone offsets and `process.env.TZ`, so `LocalDate` and other date readers follow timezone changes instead of serving a stale cached zone.
