# Changes in this release

- Resizable: a hidden panel slides on `--ouro-duration-column` and `--ouro-ease-column` unless it names its own timing, as a pane sliding in from an edge does, instead of on fixed values of its own.
- Fixed: a Tooltip without content, such as the one around a control whose `disabledReason` is `undefined`, loads its popup only once it has something to show, not on hover or keyboard focus.
