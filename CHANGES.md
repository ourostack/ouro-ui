# Changes in this release

- Fix: `NavigationMenu` skips starting and ending `scale`, `translate` and `opacity` styles when `data-ouro-instant` is set (keyboard open/close), so instant opens render and measure at full scale from the first frame without a one-frame jump or subpixel re-measurement.
