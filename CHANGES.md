# Changes in this release

- New: `Dialog`'s `onOpenChange` receives a second argument saying why it closed (`"escape-key"`, `"outside-press"`, `"close-press"` or `"swipe"`), and a kept-mounted top-aligned dialog skips reading its viewport's height when it reopens at the same size.
