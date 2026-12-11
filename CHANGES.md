# Changes in this release

- Fixed: [Rich composers focused in the same tick settle on one](registry/ouro/components/ouro/composer/composer.rich.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.rich.test.tsx::Composer rich mode focused together > settles with one of two composers focused in the same tick, without focus passing between them on later frames)"), so the page stays responsive instead of the editors taking focus from each other on a loop.
