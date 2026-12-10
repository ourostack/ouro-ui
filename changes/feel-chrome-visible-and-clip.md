---
kind: fix
area: feel
---

`feel/probe/chrome`: skip elements inside `inert` or zero-opacity ancestors in `visible`, and clip `labelGrouping`'s text rects to overflow-clipping ancestors so wrapped text clipped inside an active item's own `overflow: hidden` box does not report a false reach outside the item.
