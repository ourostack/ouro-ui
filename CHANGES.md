# Changes in this release

- Combobox: [on a phone the field's trigger reads as a button that opens a dialog](registry/ouro/components/ouro/combobox/combobox.touch.test.tsx "verify:testExists(registry/ouro/components/ouro/combobox/combobox.touch.test.tsx::Combobox on a phone > reads as a button that opens a dialog, required too, when multiple is %s)"), not a combobox, and no longer names a popup that isn't there in `aria-controls`; the sheet's search box carries `aria-required`. A test that finds the phone field by role looks for a button now.
