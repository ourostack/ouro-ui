# Changes in this release

- New: Ouro Feel [measures first-painted geometry jumps, split motion, capsule overflow, resting physical-pixel alignment and subpixel shifts](feel/README.md#L85 "verify:testExists(scripts/feel-precision.test.mjs::layout precision detects a single-frame prepend drift and resting physical pixels at each device scale)").
- Fixed: [Sheet asks for its own compositing layer only while it is dragged](registry/ouro/components/ouro/sheet/sheet-parts.tsx "verify:fileLine(registry/ouro/components/ouro/sheet/sheet-parts.tsx, /data-swiping:will-change-transform/)"), and X-ray's outlines no longer ask for one, so neither holds a layer at rest (Ouro Feel's new resting-layer check, feel/README.md#resting-layers).
