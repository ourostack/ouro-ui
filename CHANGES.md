# Changes in this release

- Fixed: in WebKit's squircle fallback a hovered or pressed Button or Toggle draws its state wash once along the inner edge of its corners, where it drew twice and left a lighter band.
- Fixed: Toolbar draws its more-contrast edge as a hairline ring plus an outline just outside it, rather than one thick ring, so the edge follows the squircle where Safari draws corners without corner-shape.
