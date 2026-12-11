# Changes in this release

- Fixed: the squircle size watcher [no longer watches the whole document for added nodes while no host list is set](registry/ouro/lib/ouro/squircle-size.test.tsx "verify:testExists(registry/ouro/lib/ouro/squircle-size.test.tsx::watchSquircleHosts > watches no part of the document while the host list is unset, only the head)"): it watches the head and stylesheet loads until the list appears, then stops observing hosts that leave the document.
