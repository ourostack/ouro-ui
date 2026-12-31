# Changes in this release

- `SegmentedControl`: the raised thumb's shadow [ends 2px from the thumb](registry/ouro/components/ouro/segmented-control/segmented-control-styles.ts "verify:fileLine(registry/ouro/components/ouro/segmented-control/segmented-control-styles.ts, /inset\(calc\(var\(--spacing\)\*-\.5\)/)"), the track's inset, and in a browser without `corner-shape` it follows the thumb's corner.
- `SnapPiP`: while the picture is hidden, the Show button's focus ring and its corners in a browser without `corner-shape` match the small frame it fills.
