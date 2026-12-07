# Changes in this release

- Fixed: a container made keyboard-scrollable looks at new children in the next frame instead of inside a mutation callback, so a mutation made during another observer's delivery no longer reports a ResizeObserver loop.
