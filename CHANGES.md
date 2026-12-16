# Changes in this release

- Fixed: Dialog's bottom-corner test checks radius and corner-shape parity under the app's own theme and pins a measurable `--radius` for its 1px hit-test and corner-pixel checks, so apps with a tighter radius (such as `0.375rem`, whose `8.4px` squircle cuts `1.34px` on the diagonal) pass it ([test](registry/ouro/components/ouro/dialog/dialog.test.tsx "verify:testExists(registry/ouro/components/ouro/dialog/dialog.test.tsx::DialogContent > matches the popup's bottom squircle corners when no footer follows it, and keeps square edges beside a header or footer)")).
