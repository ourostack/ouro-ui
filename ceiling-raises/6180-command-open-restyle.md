ceiling-raise: settings-page JavaScript +21 Dialog's useHeldTop reads popup height from ResizeObserver borderBoxSize when available to avoid an offsetHeight reflow (#6180): 115,056 bytes as CI job 154093509916 measured this pull request's tree, 21 over the base ceiling of 115,035.[^heldtop]

[^heldtop]: registry/ouro/components/ouro/dialog/dialog-parts.tsx verify:fileLine(registry/ouro/components/ouro/dialog/dialog-parts.tsx, /popupEntry\?\.borderBoxSize/)
