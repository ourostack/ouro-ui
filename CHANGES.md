# Changes in this release

- Fixed: [An overlay mounted open before any press or key is no longer counted as opened by a person when a mouse has only moved](registry/ouro/lib/ouro/use-mounted-open.test.tsx "verify:testExists(registry/ouro/lib/ouro/use-mounted-open.test.tsx::useMountedOpen > does not count an overlay open when only a mouse has moved, as WebKit reports for a page laid out under a resting pointer)"), since WebKit sends a mouse move when a page lays out under a resting pointer.
