# Changes in this release

- Fix: [Composer separates the quoted author and excerpt](registry/ouro/components/ouro/composer/composer.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer quote > keeps the author's text clear of the quoted line)") and [keeps action focus rings clear](registry/ouro/components/ouro/composer/composer.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer expanded > keeps the send and expand focus rings clear in %s at %s spacing)").
- Fixed: in Safari and other browsers without native squircle corners, the fallback now draws WebKit's own curve and a closer enclosing circle, so a surface's edge, border and shadow sit nearer the native corner.
