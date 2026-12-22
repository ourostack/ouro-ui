# Changes in this release

- Ouro check: `narrow-text` passes a page's own header or footer drawn as its column (`.ouro-page`), as it already passes `main`.
- Fixed: [Toggle's installed test reads the medium weight from the theme](registry/ouro/components/ouro/toggle/toggle.test.tsx "verify:testExists(registry/ouro/components/ouro/toggle/toggle.test.tsx::Toggle looks > rounds fully with regular-weight text with shape pill)"), so it passes in an app whose theme sets `--font-weight-medium`.
