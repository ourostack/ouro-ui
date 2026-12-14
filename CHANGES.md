# Changes in this release

- Changed: Tooltip loads Base UI's popup in its own chunk once a trigger is hovered or focused, and merges its trigger's props without Base UI's merge code, so a page of buttons with tooltips draws with less script.
