# Changes in this release

- Improved: a sheet skips the focus listeners the focus manager puts on its popup: the bubbling focusin one is left off and the focusout one is skipped while the sheet closes ([test](registry/ouro/components/ouro/sheet/sheet.test.tsx "verify:testExists(registry/ouro/components/ouro/sheet/sheet.test.tsx::guardSheetFocusListeners > runs a focusout listener while open, and skips it once closed or ending)")), and the parts share one context value across open and title updates.
