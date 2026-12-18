# Changes in this release

- Ouro Feel: the motionFrequent measure counts only motion the last hover or press caused (in the control's own component, in what it names, or in a popup it opened), so a progress bar advancing beside a hovered control no longer counts.
- Fixed: A loading icon reads its visibility only for hover, focus, input and page changes that can reach it, so unrelated activity elsewhere forces no style pass ([test](registry/ouro/lib/ouro/visible-animation.test.ts "verify:testExists(registry/ouro/lib/ouro/visible-animation.test.ts::visibleAnimation > a change away from every live icon > still reads when the pointer moves into the element that holds it)")).
