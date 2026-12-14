# Changes in this release

- Fixed: [a press on the Toaster's stack while it fades out to move clear of keyboard focus keeps the stack where it is](registry/ouro/lib/ouro/keep-focus-clear.test.ts "verify:testExists(registry/ouro/lib/ouro/keep-focus-clear.test.ts::keepFocusClear > the fade > keeps the stack where it is for a press on it while it fades out to move, and moves it for the next keyboard focus it covers (#6151))"), so a click on a toast's action, such as Undo, is no longer lost when the move lands between the press and the release.
