# Changes in this release

- Fixed: [Composer's height easing now ends as a finished transition in Chromium, not a cancelled one](registry/ouro/components/ouro/composer/composer.height.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.height.test.tsx::Composer height > keeps an easing that ends between two frames finished, rather than cancelled, as a late last frame under load reads it)"), so a test that waits for the frame's motion no longer reads the end of the easing as a cancel when the last frame comes late (#6803).
