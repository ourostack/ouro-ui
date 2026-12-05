# Changes in this release

- Added: [`--ouro-shadow-float`](registry/ouro/theme/theme.test.tsx "verify:testExists(registry/ouro/theme/theme.test.tsx::float shadow > --ouro-shadow-float draws three layers, deeper under .dark)"), the theme's shadow for a surface that floats over scrolling content (a glass pill, a composer): an edge, a close and a wide soft shadow, light and dark. An app uses it where `--shadow-md` is too tight to lift the surface off its content, and the token check accepts it as the theme's.
