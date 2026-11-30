# Changes in this release

- New: a rich Composer takes a picture pasted or dropped at the caret, draws it inline and writes it as `![alt](src)`, with `acceptPicture` to refuse or upload it and `onPicturesChange` to hand over the files.
- Fixed: Toaster no longer moves its stack to the top in WebKit for a control that the browser's own focus scroll, a frame late, brings clear of it.
