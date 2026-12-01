# Changes in this release

- Fixed: ThemePicker's trigger draws the chosen look's wordmark with the button's corner radius less its inset, so the corners nest.
- Changed: in browsers without `corner-shape`, popovers, hover cards and menus draw their hairline as a stroke clipped to the squircle, so it follows the corners instead of being cut off there.
- Fixed: the theme picker trigger's inset wordmark tile rounds to the average of its horizontal and vertical insets, so its corners nest in the button on large and small screens alike.
- Fixed: ThemePicker draws the chosen look's ring as a squircle stroke that nests with its tile, so the tile's corner stays inside the ring in Safari.
