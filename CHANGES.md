# Changes in this release

- New: Ouro check's `for-now` rule reports words typed into a page that are only true for now, such as a version number or what is coming. It is reported under "Worth a look" and leaves the exit code alone.
- New: `settleHtml`, `until` and `since` (the `lib-live-facts` item) tie a line that is only true for now to its source, so a page takes the line away, or shows it, by itself when that changes.
