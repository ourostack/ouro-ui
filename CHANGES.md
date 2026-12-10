# Changes in this release

- Composer: a picture in a `format="rich"` box draws in a [slot of a fixed size](registry/ouro/components/ouro/composer/composer.rich-picture.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.rich-picture.test.tsx::Composer pictures > keeps a picture's slot, and the line it sits on, the same size before it decodes and after, whatever its shape)"), 160 by 80 pixels, filled and cropped as a thumbnail is, so its line is as tall before the picture decodes as after; it was drawn at its own size up to 320 pixels tall.
