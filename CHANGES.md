# Changes in this release

- New: the fallback corner compiler [expands squircle-stroke() into concentric outer and inner n=4 outlines with independently inset edges](scripts/squircle-corners.test.mjs "verify:testExists(scripts/squircle-corners.test.mjs::squircle corners: stroke macros inset each inner corner on its own axes and expand every declaration)"), with [bounded widths and zero-radius defaults](scripts/squircle-stroke.test.mjs "verify:testExists(scripts/squircle-stroke.test.mjs::squircle strokes preserve their painted contours)").
