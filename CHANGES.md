# Changes in this release

- Fixed: A conversation row's status, mark and unread count now open and close their width, so the title beside them eases instead of snapping.
- Fixed: In an engine without `corner-shape`, the squircle size watcher starts after the first frames have laid out, on a one-shot size report of the root, so its read of the hosts list forces no style pass during launch ([test](registry/ouro/lib/ouro/squircle-boot.test.tsx "verify:testExists(registry/ouro/lib/ouro/squircle-boot.test.tsx::reads the hosts' size only after the first frames have laid out, so the start-up read forces no style pass)")).
- Fixed: The squircle fallback skips a preloaded script's load and finds a removed host from a set, without querying the removed subtree ([test](registry/ouro/lib/ouro/squircle-size.test.tsx "verify:testExists(registry/ouro/lib/ouro/squircle-size.test.tsx::watchSquircleHosts > a stylesheet's load, which does not bubble > skips a preload or modulepreload link's load)")).
