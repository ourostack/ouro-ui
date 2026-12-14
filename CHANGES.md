# Changes in this release

- Fixed: [keepClear](registry/ouro/lib/ouro/keep-clear.ts "verify:testExists(registry/ouro/lib/ouro/keep-clear.test.ts::keepClear > clears an opening layer by the top it settles at while it is scaled down)"), a layer that is opening clears the kept element while it fades and scales in, parked parts of the page are left out of what it measures on, and releasing it lets the element back down.
