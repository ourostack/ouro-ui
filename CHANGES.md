# Changes in this release

- Changed: Button ([test](registry/ouro/components/ouro/button/button.test.tsx "verify:testExists(registry/ouro/components/ouro/button/button.test.tsx::button branch > draws its touch target once, as its first child, in place)")) and Toggle ([test](registry/ouro/components/ouro/toggle/toggle.test.tsx "verify:testExists(registry/ouro/components/ouro/toggle/toggle.test.tsx::Toggle > draws its touch target once, as its first child, in place)")) draw their touch target in place, so a control puts one fewer React component in the tree; the DOM is the same.
