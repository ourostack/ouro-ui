# Changes in this release

- Fixed: Ouro check's painted-corner scan can isolate a surface that holds a video. Chromium keeps a video's `<source>` out of its rendered tree, so the scan's probe could not hide it and the page got a gated "could not isolate" finding. A descendant without a box paints nothing, so the scan now skips it, and when isolation does fail the finding names the descendant and the surface.
