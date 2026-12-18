# Changes in this release

- Fixed: [Combobox's single-value trigger keeps its end space only while its clear button is mounted](registry/ouro/components/ouro/combobox/combobox.touch.test.tsx "verify:testExists(registry/ouro/components/ouro/combobox/combobox.touch.test.tsx::Combobox on a phone > leaves no end space on an empty single trigger, which has no clear button beside it)").
- Fix: [Input centering tests](registry/ouro/components/ouro/field/field.test.tsx "verify:testExists(registry/ouro/components/ouro/field/field.test.tsx::Field under a press > sets font-metric centering padding on single-line inputs via FieldControl)") use fresh font measurements even when the app sets a font directly on inputs.
