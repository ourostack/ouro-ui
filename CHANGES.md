# Changes in this release

- Fixed: [a Popover, Dialog or Command that waits for the sheet's code on a phone slides its sheet in when the code arrives](registry/ouro/components/ouro/dialog/dialog.wait.touch.test.tsx "verify:testExists(registry/ouro/components/ouro/dialog/dialog.wait.touch.test.tsx::shows the trigger busy and pressed while a tap waits for the sheet's code, then opens as a sheet that slides in)"), as it does when the code was already there, instead of appearing at rest with no entrance.
