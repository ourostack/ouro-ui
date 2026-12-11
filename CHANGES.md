# Changes in this release

- Fixed: Ouro Feel's probe installs in a page init script that runs before the document has its root element, as Playwright's WebKit runs them; it adds its token probes on the first read instead of throwing.
