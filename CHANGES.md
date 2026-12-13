# Changes in this release

- Fixed: in the squircle fallback, [the border layer's default arc overlap scales with the corner radius](registry/ouro/lib/ouro/squircle-corners.ts "verify:fileLine(registry/ouro/lib/ouro/squircle-corners.ts, /max\(1px, 0\.14 \* min\(var\(--sq-\$\{k\}\), 50%\)\)/)") (at least `1px`, keeping `1px` for hosts that set `--sq-hold` and leaving explicit `--sq-seam` overrides unchanged), closing the bottom-left border seam gap on Select triggers and lowering fallback corner gaps on Linux WebKit.
