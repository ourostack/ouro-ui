# Changes in this release

- `Select`: a mouse press on a closed Select shows it pressed before its list opens, so a slow device answers straight away. After a mouse press or a tap the list opens in the task after that frame, about one frame later than before at full speed and later than that on a slow device; a key or a screen reader's press opens it as before (#7100).
- `Select`: a list that is open when the Select gets a `disabledReason` can be closed again.
