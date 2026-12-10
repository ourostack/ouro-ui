# Changes in this release

- `feel/probe/chrome`: skip elements inside `inert` or transparent ancestors in `visible`, and clip `labelGrouping` text rects to overflow-clipping ancestors.
- ModelPicker: its Composer-actions flow and alignment (`--ouro-model-picker-flow`, `--ouro-model-picker-align`) are now inline styles, [so the picker fits as before](registry/ouro/components/ouro/model-picker/model-picker.test.tsx "verify:testExists(registry/ouro/components/ouro/model-picker/model-picker.test.tsx::ModelPicker fitting > fills the slot it sits in, with its buttons at the start)"), and an app whose stylesheet scans the picker's source no longer carries two arbitrary-value utilities only the picker uses.
