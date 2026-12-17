ceiling-raise: settings-page JavaScript +23 Dialog's useHeldTop reads popup height from ResizeObserver borderBoxSize when available to avoid an offsetHeight reflow (#6180): 114,879 bytes as CI job 154056264815 measured this pull request's tree, 25 over its base's 114,854 and 23 over the base ceiling of 114,856.[^heldtop]

[^heldtop]: registry/ouro/components/ouro/dialog/dialog-parts.tsx verify:fileLine(registry/ouro/components/ouro/dialog/dialog-parts.tsx, /popupEntry\?\.borderBoxSize/)
