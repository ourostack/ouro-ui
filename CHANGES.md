# Changes in this release

- Fixed: [Toaster keeps watching up to 200ms for a browser scroll when focus lands on an off-screen control](registry/ouro/lib/ouro/keep-focus-clear.ts "verify:testExists(registry/ouro/lib/ouro/keep-focus-clear.test.ts::keepFocusClear > a scroll that brings focus into view late > waits up to 200ms for a browser scroll when focus lands on a control above the window, and leaves a scroll at 200ms to the person (#6021))"), so a delayed WebKit scroll still moves the stack clear of the focused control.
