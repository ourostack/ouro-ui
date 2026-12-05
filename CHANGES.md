# Changes in this release

- Fixed: a toaster lifted by `avoid` above a text field keyboard focus is on stays where it was lifted, not jumping to the top edge while its toast slides in: [the gap it is judged by is where the viewport rests, not the sliding toast's](registry/ouro/components/ouro/toast/toaster.test.tsx "verify:testExists(registry/ouro/components/ouro/toast/toaster.test.tsx::Toaster avoid > stays lifted above a text field with keyboard focus while its toast slides in)").
- Changed: Dialog, Popover, Command and Combobox load the sheet's code on a dynamic import, once a window could draw a sheet, so an app that splits its bundle can leave the sheet out of its first load.
