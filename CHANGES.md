# Changes in this release

- Changed: Composer's expand and collapse clips the box with a registered length (`@property --ouro-composer-inset`, in ouro-base) instead of animating `clip-path`, so it paints under a `backdrop-filter` and does not draw the end state before it starts; add `ouro-base` again to get the property and its keyframes.
- Fixed: a collapse no longer shows the formatting toolbar at the frame's full, pre-collapse height for one frame before it unmounts.
- Fixed: a collapse that turns an expand round mid-way [keeps the formatting toolbar on screen while it closes](registry/ouro/components/ouro/composer/composer.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer expanded motion > keeps the toolbar on screen for a collapse that turns an expand round mid-way, and takes it away at the end)") instead of dropping it at once.
- Composer [keeps its expanded action row clear of the frame's lower edge](registry/ouro/components/ouro/composer/composer.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer expanded > keeps the pressed expand control clearly inset from the frame's lower edge)").
