# Changes in this release

- Fixed: [Composer keeps its border and focus ring whole while it expands and collapses](registry/ouro/components/ouro/composer/composer.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer expanded motion > keeps its border and focus ring whole along the clip's edge in every frame of the move, both ways)"): a ring layer draws them along the clip's edge, where the clip used to cut the box's top edge away. ouro-base drops the unused `ouro-composer-clip` utility.
- Fixed: NavigationMenu opens and closes over the fast duration token, as a frequent action.
