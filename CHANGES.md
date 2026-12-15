# Changes in this release

- Improved: a dialog skips the focus listeners the focus manager puts on its popup: the bubbling focusin one is left off and the focusout one is skipped while the dialog closes ([test](registry/ouro/components/ouro/dialog/dialog.test.tsx "verify:testExists(registry/ouro/components/ouro/dialog/dialog.test.tsx::guardDialogFocusListeners > runs a focusout listener while open, and skips it once closed or ending)")).
