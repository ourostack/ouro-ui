# Changes in this release

- Fixed: [A rich composer's box holds nothing of its own once it has gone](registry/ouro/components/ouro/composer/composer.control.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.control.test.tsx::a rich composer's value and selection > leave the box with it, so one that has gone holds nothing of its own)"), because the box shares one set of accessors instead of closing over its editor.
