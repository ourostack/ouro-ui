# Changes in this release

- Fix: Avatar's root takes its line height from its size's text class, which the root's own fixed line height used to override.
- New: [Composer takes `context` and `tallest`](registry/ouro/components/ouro/composer/composer.resize.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.resize.test.tsx::Composer resizable edge > takes its ceiling from tallest, the most the frame may be, and counts a context line in the frame)"): `context` is a quiet line inside the box above the text, such as the status messages of the people a message goes to, and `tallest` is the most a drag or End may make the frame, for an app whose room around the box is its own.
- Fix: [A plain linked Item keeps its text clear of its focus ring](registry/ouro/components/ouro/item/item.test.tsx "verify:testExists(registry/ouro/components/ouro/item/item.test.tsx::Item with href > keeps a plain linked row's text clear of its focus ring in %s)").
